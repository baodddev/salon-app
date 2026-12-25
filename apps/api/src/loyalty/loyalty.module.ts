import { Controller, Get, Global, Injectable, Module, NotFoundException, Param, ParseIntPipe, Post } from '@nestjs/common';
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
    debt: c.loyaltyDebt ?? 0,
    totalSpend: c.totalSpend,
    tier: tier.tier,
    tierLabel: tier.label,
    nextTier: next ? { tier: next.tier.tier, label: next.tier.label, missing: next.missing } : null,
  };
}

/**
 * Tích điểm và hạng thành viên (SL-16). Điểm lưu trên hồ sơ khách nên dùng chung mọi chi nhánh;
 * sử dụng sổ nợ `loyaltyDebt` để đảm bảo bảo toàn tuyệt đối `loyaltyPoints - loyaltyDebt = Σearn - Σredeem`
 * ngay cả khi hóa đơn cũ bị hủy sau khi điểm đã được dùng trên hóa đơn khác.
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
    if (!inv.customer || inv.customer.isAnonymous) return null;
    const points = LoyaltyEngine.earn(inv.total);
    if (points <= 0 && inv.total <= 0) return null;
    await this.lockCustomer(m, inv.customer.id);
    const c = await m.findOneByOrFail(Customer, { id: inv.customer.id });
    if (c.isAnonymous) return null;
    const beforeTier = LoyaltyEngine.tier(c.totalSpend).tier;
    const next = LoyaltyEngine.applyLedgerDelta(c.loyaltyPoints, c.loyaltyDebt ?? 0, points);
    c.loyaltyPoints = next.points;
    c.loyaltyDebt = next.debt;
    c.totalSpend += inv.total;
    c.annualSpend = (c.annualSpend ?? 0) + inv.total;
    c.pointsExpireAt = new Date(Date.now() + 365 * 86400000);
    await m.save(c);
    await m.update(Invoice, inv.id, { pointsEarned: points });
    inv.pointsEarned = points;
    const after = summary(c);
    await this.audit.log(
      null, 'LOYALTY_EARN', 'Customer', c.id,
      `Hóa đơn ${inv.code}: +${points} điểm (khả dụng ${c.loyaltyPoints}${c.loyaltyDebt ? `, nợ ${c.loyaltyDebt}` : ''}), tổng chi tiêu ${c.totalSpend.toLocaleString('vi-VN')} ₫ (hạng ${after.tierLabel})${beforeTier !== after.tier ? ' — lên hạng mới' : ''}`,
      { points: c.loyaltyPoints, tier: beforeTier }, { points: c.loyaltyPoints, debt: c.loyaltyDebt, tier: after.tier }, m,
    );
    return { earned: points, ...after };
  }

  /** Đảo điểm/tổng chi tiêu của hóa đơn đã thanh toán bị hủy (ghi nợ phần thiếu, không bao giờ mất dấu thu hồi). */
  async reverseForInvoice(m: EntityManager, inv: Invoice) {
    if (!inv.customer || inv.customer.isAnonymous) return;
    await this.lockCustomer(m, inv.customer.id);
    const c = await m.findOneByOrFail(Customer, { id: inv.customer.id });
    if (c.isAnonymous) return;
    const points = inv.pointsEarned > 0 ? inv.pointsEarned : LoyaltyEngine.earn(inv.total);
    const next = LoyaltyEngine.applyLedgerDelta(c.loyaltyPoints, c.loyaltyDebt ?? 0, -points);
    c.loyaltyPoints = next.points;
    c.loyaltyDebt = next.debt;
    c.totalSpend = Math.max(0, c.totalSpend - inv.total);
    c.annualSpend = Math.max(0, (c.annualSpend ?? 0) - inv.total);
    await m.save(c);
    await this.audit.log(null, 'LOYALTY_REVERSE', 'Customer', c.id, `Hủy hóa đơn ${inv.code}: -${points} điểm (khả dụng ${c.loyaltyPoints}${c.loyaltyDebt ? `, nợ ${c.loyaltyDebt}` : ''}), -${inv.total} ₫ chi tiêu`, null, null, m);
  }

  /** Hủy hóa đơn: trả lại điểm khách đã đổi (ưu tiên trừ nợ điểm trước khi cộng vào số dư khả dụng). */
  async refundRedeemed(m: EntityManager, inv: Invoice) {
    if (!inv.customer || inv.customer.isAnonymous || inv.pointsRedeemed <= 0) return;
    await this.lockCustomer(m, inv.customer.id);
    const c = await m.findOneByOrFail(Customer, { id: inv.customer.id });
    if (c.isAnonymous) return;
    const next = LoyaltyEngine.applyLedgerDelta(c.loyaltyPoints, c.loyaltyDebt ?? 0, inv.pointsRedeemed);
    c.loyaltyPoints = next.points;
    c.loyaltyDebt = next.debt;
    await m.save(c);
    await this.audit.log(null, 'LOYALTY_REFUND', 'Customer', c.id, `Hủy hóa đơn ${inv.code}: trả lại ${inv.pointsRedeemed} điểm đã dùng (khả dụng ${c.loyaltyPoints}${c.loyaltyDebt ? `, nợ ${c.loyaltyDebt}` : ''})`, null, null, m);
  }

  /** Xét lại hạng theo chu kỳ năm & thu hồi điểm hết hạn cho toàn bộ khách hàng. */
  async evaluateAnnualTiers(now = new Date(), user?: AuthUser) {
    return this.ds.transaction(async (m) => {
      const customers = await m.find(Customer, { where: { isAnonymous: false } });
      let expiredTotal = 0;
      let evaluated = 0;
      for (const c of customers) {
        if (c.anonymizedAt) continue;
        const result = LoyaltyEngine.evaluateAnnualLoyalty(
          { loyaltyPoints: c.loyaltyPoints, totalSpend: c.totalSpend, annualSpend: c.annualSpend ?? 0, pointsExpireAt: c.pointsExpireAt },
          now,
        );
        if (result.expiredPoints > 0) {
          c.loyaltyPoints = Math.max(0, c.loyaltyPoints - result.expiredPoints);
          expiredTotal += result.expiredPoints;
        }
        c.annualSpend = 0;
        c.tierEvaluatedAt = now;
        await m.save(c);
        evaluated++;
      }
      await this.audit.log(user ?? null, 'LOYALTY_ANNUAL_EVAL', 'Customer', null, `Xét hạng năm cho ${evaluated} khách, hết hạn ${expiredTotal} điểm`, null, { evaluated, expiredTotal }, m);
      return { evaluated, expiredPoints: expiredTotal, evaluatedAt: now };
    });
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

  @Roles(Role.OWNER) @Post('loyalty/evaluate-annual')
  evaluateAnnual(@CurrentUser() u: AuthUser) {
    return this.svc.evaluateAnnualTiers(new Date(), u);
  }

  /** Chỉ chủ salon và quầy xem điểm & tổng chi tiêu khách (chặn IDOR từ thợ, SRS §22). */
  @Roles(Role.OWNER, Role.RECEPTIONIST) @Get('loyalty/customers/:id')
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
