import { Controller, Get, Global, Injectable, Module, NotFoundException, Param, ParseIntPipe } from '@nestjs/common';
import { InjectDataSource, TypeOrmModule } from '@nestjs/typeorm';
import { ApiTags } from '@nestjs/swagger';
import { DataSource, EntityManager } from 'typeorm';
import { Invoice } from '../billing/billing.entities';
import { Customer } from '../customers/customer.entity';
import { AuthUser, CurrentUser, Public, Roles } from '../common/auth.decorators';
import { Role } from '../common/enums';
import { AuditService } from '../common/shared.services';
import { LoyaltyEngine, LOYALTY_TIERS, VND_PER_POINT_EARNED, VND_PER_POINT_REDEEMED } from './loyalty.engine';

/** Hồ sơ tích điểm của khách: điểm, tổng chi tiêu, hạng và mốc lên hạng kế tiếp. */
function summary(c: Customer) {
  const tier = LoyaltyEngine.tier(c.totalSpend);
  const next = LoyaltyEngine.nextTier(c.totalSpend);
  return {
    customerId: c.id,
    customerCode: c.code,
    fullName: c.fullName,
    points: c.loyaltyPoints,
    totalSpend: c.totalSpend,
    tier: tier.tier,
    tierLabel: tier.label,
    nextTier: next ? { tier: next.tier.tier, label: next.tier.label, missing: next.missing } : null,
  };
}

/**
 * Tích điểm và hạng thành viên (SL-16). Điểm lưu trên hồ sơ khách nên dùng chung mọi chi nhánh;
 * điểm được cộng khi hóa đơn thanh toán xong và hoàn lại khi hủy hóa đơn.
 */
@Injectable()
export class LoyaltyService {
  constructor(@InjectDataSource() private readonly ds: DataSource, private readonly audit: AuditService) {}

  /** Khóa hồ sơ khách trong giao dịch hiện tại trước khi đọc/ghi số dư điểm (dùng chung với module hóa đơn). */
  async lockCustomer(m: EntityManager, customerId: number) {
    await m.query('SELECT id FROM customers WHERE id = $1 FOR UPDATE', [customerId]);
  }

  async ofCustomer(id: number, m: EntityManager = this.ds.manager) {
    const c = await m.findOneBy(Customer, { id });
    if (!c) throw new NotFoundException('Không tìm thấy khách hàng');
    return summary(c);
  }

  /** Cộng điểm và tổng chi tiêu cho hóa đơn vừa thu đủ tiền (gọi trong giao dịch thanh toán). */
  async earnForInvoice(m: EntityManager, inv: Invoice) {
    if (!inv.customer) return null;
    const points = LoyaltyEngine.earn(inv.total);
    if (points <= 0 && inv.total <= 0) return null;
    await this.lockCustomer(m, inv.customer.id);
    const c = await m.findOneByOrFail(Customer, { id: inv.customer.id });
    const beforeTier = LoyaltyEngine.tier(c.totalSpend).tier;
    c.loyaltyPoints += points;
    c.totalSpend += inv.total;
    await m.save(c);
    const after = summary(c);
    await this.audit.log(
      null, 'LOYALTY_EARN', 'Customer', c.id,
      `Hóa đơn ${inv.code}: +${points} điểm, tổng chi tiêu ${c.totalSpend.toLocaleString('vi-VN')} ₫ (hạng ${after.tierLabel})${beforeTier !== after.tier ? ' — lên hạng mới' : ''}`,
      { points: c.loyaltyPoints - points, tier: beforeTier }, { points: c.loyaltyPoints, tier: after.tier }, m,
    );
    return { earned: points, ...after };
  }

  /** Đảo điểm/tổng chi tiêu của hóa đơn đã thanh toán bị hủy. */
  async reverseForInvoice(m: EntityManager, inv: Invoice) {
    if (!inv.customer) return;
    await this.lockCustomer(m, inv.customer.id);
    const c = await m.findOneByOrFail(Customer, { id: inv.customer.id });
    const points = LoyaltyEngine.earn(inv.total);
    c.loyaltyPoints = Math.max(0, c.loyaltyPoints - points);
    c.totalSpend = Math.max(0, c.totalSpend - inv.total);
    await m.save(c);
    await this.audit.log(null, 'LOYALTY_REVERSE', 'Customer', c.id, `Hủy hóa đơn ${inv.code}: -${points} điểm, -${inv.total} ₫ chi tiêu`, null, null, m);
  }

  /** Hủy hóa đơn: trả lại điểm khách đã đổi để lần sau dùng tiếp. */
  async refundRedeemed(m: EntityManager, inv: Invoice) {
    if (!inv.customer || inv.pointsRedeemed <= 0) return;
    await this.lockCustomer(m, inv.customer.id);
    const c = await m.findOneByOrFail(Customer, { id: inv.customer.id });
    c.loyaltyPoints += inv.pointsRedeemed;
    await m.save(c);
    await this.audit.log(null, 'LOYALTY_REFUND', 'Customer', c.id, `Hủy hóa đơn ${inv.code}: trả lại ${inv.pointsRedeemed} điểm đã dùng`, null, null, m);
  }

}

@ApiTags('loyalty')
@Controller()
export class LoyaltyController {
  constructor(private readonly svc: LoyaltyService) {}

  /** Bảng hạng và tỷ lệ quy đổi (công khai cho web khách). */
  @Public() @Get('loyalty/tiers')
  tiers() {
    return { tiers: LOYALTY_TIERS, vndPerPointEarned: VND_PER_POINT_EARNED, vndPerPointRedeemed: VND_PER_POINT_REDEEMED };
  }

  @Roles(Role.CUSTOMER) @Get('loyalty/me')
  me(@CurrentUser() u: AuthUser) {
    return this.svc.ofCustomer(u.customerId!);
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST, Role.STYLIST) @Get('loyalty/customers/:id')
  ofCustomer(@Param('id', ParseIntPipe) id: number) {
    return this.svc.ofCustomer(id);
  }

}

/** Toàn cục để module thanh toán cộng/hoàn điểm ngay trong giao dịch thanh toán. */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([Customer, Invoice])],
  controllers: [LoyaltyController],
  providers: [LoyaltyService],
  exports: [LoyaltyService],
})
export class LoyaltyModule {}
