import { BadRequestException, Body, Controller, Get, Module, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApiTags, PartialType } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Matches, Max, MaxLength, Min, NotEquals } from 'class-validator';
import { CommissionLine, Invoice, InvoiceItem, Payment, Promotion } from './billing.entities';
import { CashDrawerShift } from './cash-drawer.entity';
import { DiscountApprovalRequest, DiscountApprovalStatus } from './discount-approval.entity';
import { FinanceControlsService } from './finance-controls.service';
import { BillingService } from './billing.service';
import { CustomerPackage, ServicePackage, Voucher } from './prepaid.entities';
import { PrepaidService } from './prepaid.service';
import { AuthUser, BranchOf, CurrentUser, Public, Roles } from '../common/auth.decorators';
import { RateLimit } from '../common/rate-limit';
import { branchScope } from '../common/branch-scope';
import { InvoiceStatus, PaymentMethod, PromotionType, Role } from '../common/enums';
import { isValidVnMonth, vnDateString } from '../common/time';

export class AddProductDto {
  @IsInt({ message: '$property phải là số nguyên' }) productId: number;
  @IsInt({ message: '$property phải là số nguyên' }) @Min(1, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) quantity: number;
}

export class PayDto {
  @IsIn([PaymentMethod.CASH, PaymentMethod.TRANSFER], { message: '$property phải là một trong các giá trị cho phép' }) method: PaymentMethod;
  @IsInt({ message: '$property phải là số nguyên' }) @Min(1, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) @Max(1_000_000_000) amount: number;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) @MaxLength(80) reference?: string;
  @IsOptional() @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) confirmed?: boolean;
}

export class ReasonDto {
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty({ message: '$property không được để trống' }) reason: string;
  /** Hủy hóa đơn đã thu tiền: xác nhận đã hoàn tiền cho khách. */
  @IsOptional() @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) refund?: boolean;
}

export class AdjustmentDto {
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty({ message: '$property không được để trống' }) @MaxLength(200) description: string;
  /** Âm = giảm giá, dương = phụ thu (VND). */
  @IsInt({ message: '$property phải là số nguyên' }) @NotEquals(0, { message: '$property phải khác $constraint1' }) @Min(-1_000_000_000) @Max(1_000_000_000) amount: number;
}

export class ResolvePaymentDto {
  @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) success: boolean;
}

export class RedeemPointsDto {
  /** Số điểm tích lũy muốn đổi thành giảm giá (1 điểm = 1.000 ₫). */
  @IsInt() @Min(1) points: number;
}

export class PromotionDto {
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty() @MaxLength(120) name: string;
  @IsEnum(PromotionType, { message: '$property phải là giá trị hợp lệ' }) type: PromotionType;
  @IsInt({ message: '$property phải là số nguyên' }) @Min(0, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) @Max(1_000_000_000) value: number;
  @IsOptional() @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) memberOnly?: boolean;
  @IsOptional() @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) firstVisitOnly?: boolean;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) serviceCategory?: string | null;
  @IsOptional() @IsInt() branchId?: number | null;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) startDate?: string | null;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) endDate?: string | null;
  @IsOptional() @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) active?: boolean;
}

export class UpdatePromotionDto extends PartialType(PromotionDto) {}

export class SellPackageDto {
  @IsInt({ message: '$property phải là số nguyên' }) packageId: number;
}

export class ApplyVoucherDto {
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty({ message: '$property không được để trống' }) code: string;
}

export class PackageDto {
  @IsString({ message: '$property phải là chuỗi ký tự' }) @IsNotEmpty({ message: '$property không được để trống' }) @MaxLength(120) name: string;
  @IsInt({ message: '$property phải là số nguyên' }) serviceId: number;
  @IsInt({ message: '$property phải là số nguyên' }) @Min(1, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) sessions: number;
  @IsInt({ message: '$property phải là số nguyên' }) @Min(0, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) @Max(1_000_000_000) price: number;
  @IsInt({ message: '$property phải là số nguyên' }) @Min(1, { message: '$property phải lớn hơn hoặc bằng $constraint1' }) @Max(3650) validDays: number;
  @IsOptional() @IsBoolean({ message: '$property phải là giá trị đúng hoặc sai' }) active?: boolean;
}

export class UpdatePackageDto extends PartialType(PackageDto) {}

export class VoucherDto {
  @IsInt({ message: '$property phải là số nguyên' }) @Min(1000, { message: '$property lớn hơn hoặc bằng $constraint1' }) value: number;
  /** Ngày cuối còn dùng được, "YYYY-MM-DD". */
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: '$property phải có dạng YYYY-MM-DD' }) expiresOn: string;
  @IsOptional() @IsString({ message: '$property phải là chuỗi ký tự' }) @MaxLength(200, { message: '$property tối đa $constraint1 ký tự' }) note?: string;
}

export class TipDto {
  @IsInt() @Min(0) @Max(100_000_000) amount: number;
  @IsOptional() @IsInt() recipientId?: number | null;
}

export class OpenCashDrawerDto {
  @IsOptional() @IsInt() branchId?: number;
  @IsInt() @Min(0) @Max(1_000_000_000) openingFloat: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class CloseCashDrawerDto {
  @IsInt() @Min(0) @Max(1_000_000_000) actualCash: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class ReviewCashDrawerDto {
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class DecideDiscountApprovalDto {
  @IsBoolean() approve: boolean;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

const DESK = [Role.OWNER, Role.RECEPTIONIST];

function monthRange(month?: string) {
  const m = month ?? vnDateString(new Date()).slice(0, 7);
  if (!isValidVnMonth(m)) throw new BadRequestException('Tháng không hợp lệ (YYYY-MM)');
  const [y, mm] = m.split('-').map(Number);
  const last = new Date(Date.UTC(y, mm, 0)).getUTCDate();
  return { from: `${m}-01`, to: `${m}-${String(last).padStart(2, '0')}` };
}

@ApiTags('billing')
@Controller()
export class BillingController {
  constructor(
    private readonly svc: BillingService,
    private readonly prepaid: PrepaidService,
    private readonly finance: FinanceControlsService,
  ) {}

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

  @Roles(...DESK) @BranchOf('invoices') @Post('invoices/:id/tip')
  setTip(@Param('id', ParseIntPipe) id: number, @Body() dto: TipDto, @CurrentUser() u: AuthUser) {
    return this.svc.setTip(id, dto.amount, dto.recipientId, u);
  }

  @Roles(...DESK) @Get('cash-drawer')
  listCashShifts(@CurrentUser() u: AuthUser, @Query('branchId') branchId?: string) {
    return this.finance.listShifts(branchScope(u, branchId));
  }

  @Roles(...DESK) @Post('cash-drawer/open')
  openCashShift(@Body() dto: OpenCashDrawerDto, @CurrentUser() u: AuthUser) {
    return this.finance.openShift(dto, u);
  }

  @Roles(...DESK) @Post('cash-drawer/:id/close')
  closeCashShift(@Param('id', ParseIntPipe) id: number, @Body() dto: CloseCashDrawerDto, @CurrentUser() u: AuthUser) {
    return this.finance.closeShift(id, dto, u);
  }

  @Roles(Role.OWNER, Role.BRANCH_MANAGER) @Post('cash-drawer/:id/review')
  reviewCashShift(@Param('id', ParseIntPipe) id: number, @Body() dto: ReviewCashDrawerDto, @CurrentUser() u: AuthUser) {
    return this.finance.reviewShift(id, dto.note, u);
  }

  @Roles(Role.OWNER, Role.BRANCH_MANAGER, Role.RECEPTIONIST) @Get('discount-approvals')
  listDiscountApprovals(@CurrentUser() u: AuthUser, @Query('branchId') branchId?: string, @Query('status') status?: DiscountApprovalStatus) {
    return this.finance.listDiscountApprovals(branchScope(u, branchId), status);
  }

  @Roles(Role.OWNER, Role.BRANCH_MANAGER) @Post('discount-approvals/:id/decide')
  decideDiscountApproval(@Param('id', ParseIntPipe) id: number, @Body() dto: DecideDiscountApprovalDto, @CurrentUser() u: AuthUser) {
    return this.finance.decideDiscountApproval(id, dto.approve, dto.note, u);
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

  @Roles(...DESK) @BranchOf('invoices') @Post('invoices/:id/packages')
  sellPackage(@Param('id', ParseIntPipe) id: number, @Body() dto: SellPackageDto, @CurrentUser() u: AuthUser) {
    return this.svc.sellPackage(id, dto.packageId, u);
  }

  @Roles(...DESK) @BranchOf('invoices') @Post('invoices/:id/vouchers')
  applyVoucher(@Param('id', ParseIntPipe) id: number, @Body() dto: ApplyVoucherDto, @CurrentUser() u: AuthUser) {
    return this.svc.applyVoucher(id, dto.code, u);
  }

  /** QR VietQR đặt cọc cho lịch đang chờ cọc; công khai vì khách đặt lịch không cần đăng nhập. */
  @Public() @RateLimit(30, 600) @Get('deposit-qr/:code')
  depositQr(@Param('code') code: string) {
    return this.svc.depositQr(code);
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

  @Roles(...DESK) @Get('packages')
  packages() {
    return this.prepaid.listPackages();
  }

  @Roles(Role.OWNER) @Post('packages')
  createPackage(@Body() dto: PackageDto, @CurrentUser() u: AuthUser) {
    return this.prepaid.savePackage(dto, u);
  }

  @Roles(Role.OWNER) @Patch('packages/:id')
  updatePackage(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdatePackageDto, @CurrentUser() u: AuthUser) {
    return this.prepaid.savePackage(dto, u, id);
  }

  @Roles(Role.OWNER) @Get('vouchers')
  vouchers() {
    return this.prepaid.listVouchers();
  }

  @Roles(Role.OWNER) @Post('vouchers')
  issueVoucher(@Body() dto: VoucherDto, @CurrentUser() u: AuthUser) {
    return this.prepaid.issueVoucher(dto, u);
  }

  @Roles(Role.OWNER) @Patch('vouchers/:id/cancel')
  cancelVoucher(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    return this.prepaid.cancelVoucher(id, u);
  }

  @Roles(...DESK) @Get('customers/:customerId/packages')
  customerPackages(@Param('customerId', ParseIntPipe) customerId: number) {
    return this.prepaid.listCustomerPackages(customerId);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Invoice, InvoiceItem, Payment, Promotion, CommissionLine, ServicePackage, CustomerPackage, Voucher, CashDrawerShift, DiscountApprovalRequest])],
  controllers: [BillingController],
  providers: [BillingService, PrepaidService, FinanceControlsService],
  exports: [BillingService, FinanceControlsService],
})
export class BillingModule {}
