import { Body, Controller, Get, Module, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApiTags, PartialType } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Min, NotEquals } from 'class-validator';
import { CommissionLine, Invoice, InvoiceItem, Payment, Promotion } from './billing.entities';
import { BillingService } from './billing.service';
import { AuthUser, BranchOf, CurrentUser, Roles } from '../common/auth.decorators';
import { branchScope } from '../common/branch-scope';
import { InvoiceStatus, PaymentMethod, PromotionType, Role } from '../common/enums';
import { vnDateString } from '../common/time';

export class AddProductDto {
  @IsInt({ message: '$property phải là số nguyên' }) productId: number;
  @IsInt({ message: '$property phải là số nguyên' }) @Min(1, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) quantity: number;
}

export class PayDto {
  @IsIn([PaymentMethod.CASH, PaymentMethod.TRANSFER], { message: '$property phải là một trong các giá trị cho phép' }) method: PaymentMethod;
  @IsInt({ message: '$property phải là số nguyên' }) @Min(1, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) amount: number;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) reference?: string;
  @IsOptional() @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) confirmed?: boolean;
}

export class ReasonDto {
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty({ message: '$property không được để trống' }) reason: string;
  /** Hủy hóa đơn đã thu tiền: xác nhận đã hoàn tiền cho khách. */
  @IsOptional() @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) refund?: boolean;
}

export class AdjustmentDto {
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty({ message: '$property không được để trống' }) description: string;
  /** Âm = giảm giá, dương = phụ thu (VND). */
  @IsInt({ message: '$property phải là số nguyên' }) @NotEquals(0, { message: '$property phải khác $constraint1' }) amount: number;
}

export class ResolvePaymentDto {
  @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) success: boolean;
}

export class RedeemPointsDto {
  /** Số điểm tích lũy muốn đổi thành giảm giá (1 điểm = 1.000 ₫). */
  @IsInt() @Min(1) points: number;
}

export class PromotionDto {
  @IsString({ message: '$property phải là chuỗi ký tự' }) name: string;
  @IsEnum(PromotionType, { message: '$property phải là giá trị hợp lệ' }) type: PromotionType;
  @IsInt({ message: '$property phải là số nguyên' }) @Min(0, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) value: number;
  @IsOptional() @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) memberOnly?: boolean;
  @IsOptional() @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) firstVisitOnly?: boolean;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) serviceCategory?: string | null;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) startDate?: string | null;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) endDate?: string | null;
  @IsOptional() @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) active?: boolean;
}

export class UpdatePromotionDto extends PartialType(PromotionDto) {}

const DESK = [Role.OWNER, Role.RECEPTIONIST];

function monthRange(month?: string) {
  const m = month ?? vnDateString(new Date()).slice(0, 7);
  const [y, mm] = m.split('-').map(Number);
  const last = new Date(Date.UTC(y, mm, 0)).getUTCDate();
  return { from: `${m}-01`, to: `${m}-${String(last).padStart(2, '0')}` };
}

@ApiTags('billing')
@Controller()
export class BillingController {
  constructor(private readonly svc: BillingService) {}

  @Roles(...DESK) @Get('invoices')
  list(@CurrentUser() u: AuthUser, @Query('date') date?: string, @Query('status') status?: InvoiceStatus, @Query('branchId') branchId?: string) {
    return this.svc.list(date, status, branchScope(u, branchId));
  }

  @Roles(...DESK) @BranchOf('invoices') @Get('invoices/:id')
  get(@Param('id', ParseIntPipe) id: number) {
    return this.svc.get(id);
  }

  @Roles(...DESK) @BranchOf('service_sessions', 'sessionId') @Post('sessions/:sessionId/invoice')
  fromSession(@Param('sessionId', ParseIntPipe) sessionId: number, @CurrentUser() u: AuthUser) {
    return this.svc.createFromSession(sessionId, u);
  }

  @Roles(...DESK) @BranchOf('invoices') @Post('invoices/:id/products')
  addProduct(@Param('id', ParseIntPipe) id: number, @Body() dto: AddProductDto, @CurrentUser() u: AuthUser) {
    return this.svc.addProduct(id, dto.productId, dto.quantity, u);
  }

  @Roles(...DESK) @BranchOf('invoices') @Post('invoices/:id/adjustments')
  adjust(@Param('id', ParseIntPipe) id: number, @Body() dto: AdjustmentDto, @CurrentUser() u: AuthUser) {
    return this.svc.addAdjustment(id, dto, u);
  }

  @Roles(...DESK) @BranchOf('invoices') @Post('invoices/:id/items/:itemId/remove')
  removeItem(@Param('id', ParseIntPipe) id: number, @Param('itemId', ParseIntPipe) itemId: number, @CurrentUser() u: AuthUser) {
    return this.svc.removeItem(id, itemId, u);
  }

  @Roles(...DESK) @BranchOf('invoices') @Post('invoices/:id/submit')
  submit(@Param('id', ParseIntPipe) id: number) {
    return this.svc.submit(id);
  }

  @Roles(...DESK) @BranchOf('invoices') @Post('invoices/:id/cancel')
  cancel(@Param('id', ParseIntPipe) id: number, @Body() dto: ReasonDto, @CurrentUser() u: AuthUser) {
    return this.svc.cancel(id, dto.reason, u, dto.refund === true);
  }

  /** Đổi điểm tích lũy thành giảm giá trên hóa đơn chưa chốt (SL-16). */
  @Roles(...DESK) @BranchOf('invoices') @Post('invoices/:id/redeem-points')
  redeem(@Param('id', ParseIntPipe) id: number, @Body() dto: RedeemPointsDto, @CurrentUser() u: AuthUser) {
    return this.svc.redeemPoints(id, dto.points, u);
  }

  @Roles(...DESK) @BranchOf('invoices') @Post('invoices/:id/payments')
  pay(@Param('id', ParseIntPipe) id: number, @Body() dto: PayDto, @CurrentUser() u: AuthUser) {
    return this.svc.pay(id, dto, u);
  }

  @Roles(...DESK) @Post('payments/:id/resolve')
  resolve(@Param('id', ParseIntPipe) id: number, @Body() dto: ResolvePaymentDto, @CurrentUser() u: AuthUser) {
    return this.svc.resolvePayment(id, dto.success, u);
  }

  /** Hoa hồng cá nhân (stylist/thợ phụ) theo tháng "YYYY-MM". */
  @Roles(Role.STYLIST, Role.ASSISTANT, Role.RECEPTIONIST, Role.OWNER) @Get('commissions/mine')
  mine(@CurrentUser() u: AuthUser, @Query('month') month?: string) {
    const r = monthRange(month);
    return this.svc.commissionsOf(u.employeeId!, r.from, r.to);
  }

  @Roles(Role.OWNER) @Get('commissions/:employeeId')
  ofEmployee(@Param('employeeId', ParseIntPipe) id: number, @Query('month') month?: string) {
    const r = monthRange(month);
    return this.svc.commissionsOf(id, r.from, r.to);
  }

  @Roles(Role.OWNER, Role.RECEPTIONIST) @Get('promotions')
  promotions() {
    return this.svc.listPromotions();
  }

  @Roles(Role.OWNER) @Post('promotions')
  createPromotion(@Body() dto: PromotionDto, @CurrentUser() u: AuthUser) {
    return this.svc.savePromotion(dto, u);
  }

  @Roles(Role.OWNER) @Patch('promotions/:id')
  updatePromotion(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdatePromotionDto, @CurrentUser() u: AuthUser) {
    return this.svc.savePromotion(dto, u, id);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Invoice, InvoiceItem, Payment, Promotion, CommissionLine])],
  controllers: [BillingController],
  providers: [BillingService],
  exports: [BillingService],
})
export class BillingModule {}
