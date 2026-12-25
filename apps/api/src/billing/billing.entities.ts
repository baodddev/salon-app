import { Check, Column, Entity, Index, ManyToOne, OneToMany } from 'typeorm';
import { BaseEntity, moneyColumn } from '../common/base.entity';
import { BusinessRuleError } from '../common/business.error';
import { Money } from '../common/value-objects';
import { AssignmentRole, InvoiceItemType, InvoiceStatus, PaymentMethod, PaymentStatus, PromotionType } from '../common/enums';
import { Branch } from '../branches/branch.entity';
import { Customer } from '../customers/customer.entity';
import { Employee } from '../employees/employee.entities';
import { ServiceSession } from '../sessions/session.entities';

/** Vòng đời hóa đơn (mục 4.3.2). */
export const INVOICE_TRANSITIONS: Record<InvoiceStatus, InvoiceStatus[]> = {
  [InvoiceStatus.DRAFT]: [InvoiceStatus.PENDING, InvoiceStatus.CANCELLED],
  [InvoiceStatus.PENDING]: [InvoiceStatus.PAID, InvoiceStatus.CANCELLED],
  [InvoiceStatus.PAID]: [InvoiceStatus.CANCELLED],
  [InvoiceStatus.CANCELLED]: [],
};

/** Hóa đơn. Tổng tiền và giá từng dòng được chốt tại thời điểm lập (BR-07). */
@Entity('invoices')
@Index('UQ_invoices_active_session', ['session'], { unique: true, where: `"status" <> 'CANCELLED' AND "sessionId" IS NOT NULL` })
@Check('CHK_invoices_nonneg', `subtotal >= 0 AND "discountTotal" >= 0 AND total >= 0 AND "pointsRedeemed" >= 0 AND "pointsEarned" >= 0`)
export class Invoice extends BaseEntity {
  @Column({ unique: true, length: 20 })
  code: string;

  @ManyToOne(() => ServiceSession, { nullable: true, eager: true })
  session: ServiceSession | null;

  @ManyToOne(() => Customer, { nullable: true, eager: true })
  customer: Customer | null;

  /** Chi nhánh lập hóa đơn (theo phiên phục vụ) — báo cáo doanh thu tách theo chi nhánh. */
  @ManyToOne(() => Branch, { eager: true })
  branch: Branch;

  @Column({ type: 'enum', enum: InvoiceStatus, default: InvoiceStatus.DRAFT })
  status: InvoiceStatus;

  @Column(moneyColumn)
  subtotal: number;

  @Column(moneyColumn)
  discountTotal: number;

  @Column(moneyColumn)
  total: number;

  @Column({ type: 'varchar', length: 200, nullable: true })
  promotionName: string | null;

  /** Chương trình khuyến mãi đã áp dụng (dò theo id, tên không unique). */
  @Column({ type: 'int', nullable: true })
  promotionId: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  paidAt: Date | null;

  /** Điểm tích lũy khách đã đổi trên hóa đơn này (SL-16); hủy hóa đơn thì hoàn lại điểm. */
  @Column({ default: 0 })
  pointsRedeemed: number;

  /** Điểm tích lũy thực tế đã cộng khi hóa đơn này PAID; dùng khi hủy để thu hồi chính xác. */
  @Column({ default: 0 })
  pointsEarned: number;

  /** Dòng điều chỉnh sinh ra từ lần đổi điểm — xóa dòng này thì hoàn lại điểm tương ứng. */
  @Column({ type: 'int', nullable: true })
  pointsAdjustmentItemId: number | null;

  @Column({ type: 'text', nullable: true })
  cancelReason: string | null;

  /** Tiền tip khách gửi thêm cho thợ (không tính vào doanh thu dịch vụ / thuế). */
  @Column(moneyColumn)
  tipAmount: number;

  @Column({ type: 'int', nullable: true })
  tipRecipientId: number | null;

  @ManyToOne(() => Employee, { nullable: true, eager: true })
  createdBy: Employee | null;

  @OneToMany(() => InvoiceItem, (i) => i.invoice, { cascade: true, eager: true })
  items: InvoiceItem[];

  @OneToMany(() => Payment, (p) => p.invoice, { eager: true })
  payments: Payment[];

  /** Tính lại tổng từ các dòng bằng Value Object Money. */
  recalculate(): void {
    const { subtotal, discountTotal, total } = Invoice.computeTotals(this.items ?? []);
    this.subtotal = subtotal;
    this.discountTotal = discountTotal;
    this.total = total;
  }

  /** Xem trước tổng tiền nếu bỏ một dòng mà không làm biến đổi danh sách hiện tại. */
  previewTotalsWithout(itemId: number): {
    remainingItems: InvoiceItem[];
    subtotal: number;
    discountTotal: number;
    total: number;
  } {
    const remainingItems = (this.items ?? []).filter((i) => i.id !== itemId);
    return {
      remainingItems,
      ...Invoice.computeTotals(remainingItems),
    };
  }

  private static computeTotals(items: InvoiceItem[]): {
    subtotal: number;
    discountTotal: number;
    total: number;
  } {
    const subtotal = items.reduce((acc, i) => acc.add(Money.of(i.unitPrice * i.quantity)), Money.zero());
    const discountTotal = items.reduce((acc, i) => acc.add(Money.of(i.discount)), Money.zero());
    const total = subtotal.subtract(discountTotal).clampNonNegative();
    return {
      subtotal: subtotal.toNumber(),
      discountTotal: discountTotal.toNumber(),
      total: total.toNumber(),
    };
  }

  paidAmount(): number {
    return (this.payments ?? []).filter((p) => p.status === PaymentStatus.SUCCEEDED).reduce((s, p) => s + p.amount, 0);
  }

  isEditable(): boolean {
    return this.status === InvoiceStatus.DRAFT || this.status === InvoiceStatus.PENDING;
  }

  canTransitionTo(next: InvoiceStatus): boolean {
    return INVOICE_TRANSITIONS[this.status].includes(next);
  }

  transitionTo(next: InvoiceStatus, reason?: string): void {
    if (!this.canTransitionTo(next)) {
      throw new BusinessRuleError('LIFECYCLE', `Không thể chuyển hóa đơn từ ${this.status} sang ${next}`);
    }
    this.status = next;
    if (reason) this.cancelReason = reason;
  }

  /**
   * Thêm dòng điều chỉnh thủ công (FR-13): `amount` âm = giảm giá, dương = phụ thu.
   * Chỉ hóa đơn chưa chốt; tổng sau điều chỉnh không âm và không thấp hơn số khách đã trả.
   */
  addAdjustment(description: string, amount: number): InvoiceItem {
    if (!this.isEditable()) throw new BusinessRuleError('BR-10', 'Hóa đơn đã chốt hoặc đã hủy');
    const text = (description ?? '').trim();
    if (!text) throw new BusinessRuleError('BR-06', 'Cần ghi mô tả cho dòng điều chỉnh');
    if (!Number.isInteger(amount) || amount === 0) throw new BusinessRuleError('BR-06', 'Số tiền điều chỉnh phải là số nguyên khác 0');
    const next = this.subtotal - this.discountTotal + amount;
    if (next < 0) throw new BusinessRuleError('BR-06', 'Giảm giá vượt quá tổng hóa đơn');
    const paid = this.paidAmount();
    if (next < paid) throw new BusinessRuleError('BR-06', `Tổng sau điều chỉnh thấp hơn số đã thu (${paid.toLocaleString('vi-VN')} ₫)`);
    const item = Object.assign(new InvoiceItem(), { type: InvoiceItemType.ADJUSTMENT, refId: 0, description: text, unitPrice: amount, quantity: 1, discount: 0 });
    this.items = [...(this.items ?? []), item];
    this.recalculate();
    return item;
  }
}

/** Dòng hóa đơn: lưu tên, đơn giá thực tế, giảm giá của dòng. */
@Entity('invoice_items')
@Check('CHK_invoice_items_valid', `quantity > 0 AND discount >= 0`)
export class InvoiceItem extends BaseEntity {
  @ManyToOne(() => Invoice, (i) => i.items, { onDelete: 'CASCADE' })
  invoice: Invoice;

  @Column({ type: 'enum', enum: InvoiceItemType })
  type: InvoiceItemType;

  /** id của ServiceSessionItem (SERVICE) hoặc Product (PRODUCT). */
  @Column()
  refId: number;

  @Column({ length: 200 })
  description: string;

  @Column(moneyColumn)
  unitPrice: number;

  @Column({ default: 1 })
  quantity: number;

  @Column(moneyColumn)
  discount: number;

  lineTotal(): number {
    return this.unitPrice * this.quantity - this.discount;
  }
}

/** Giao dịch thanh toán. `reference` duy nhất để chống ghi nhận trùng (BR-15). */
@Entity('payments')
@Check('CHK_payments_sign', `method = 'REFUND' OR amount > 0`)
export class Payment extends BaseEntity {
  @ManyToOne(() => Invoice, (i) => i.payments, { onDelete: 'CASCADE' })
  invoice: Invoice;

  @Column({ type: 'enum', enum: PaymentMethod })
  method: PaymentMethod;

  @Column(moneyColumn)
  amount: number;

  @Column({ type: 'enum', enum: PaymentStatus, default: PaymentStatus.INITIATED })
  status: PaymentStatus;

  @Index({ unique: true })
  @Column({ length: 80 })
  reference: string;

  @ManyToOne(() => Employee, { nullable: true, eager: true })
  recordedBy: Employee | null;

  @Column({ type: 'timestamptz', nullable: true })
  confirmedAt: Date | null;
}

/** Chương trình khuyến mãi (mục 3.5). */
@Entity('promotions')
@Check('CHK_promotions_valid', `value >= 0 AND (type <> 'PERCENT' OR value <= 100)`)
export class Promotion extends BaseEntity {
  @Column({ length: 120 })
  name: string;

  @Column({ type: 'enum', enum: PromotionType })
  type: PromotionType;

  /** % (0-100) hoặc số tiền VND. */
  @Column({ type: 'bigint', transformer: { to: (v: number) => v, from: (v: string) => Number(v) } })
  value: number;

  @Column({ default: true })
  memberOnly: boolean;

  /** Chỉ áp dụng lần đầu sau khi đăng ký thành viên. */
  @Column({ default: false })
  firstVisitOnly: boolean;

  /** null = mọi nhóm dịch vụ. */
  @Column({ type: 'varchar', length: 40, nullable: true })
  serviceCategory: string | null;

  /** null = áp dụng toàn hệ thống; có giá trị = chỉ áp dụng tại chi nhánh này. */
  @ManyToOne(() => Branch, { nullable: true, eager: true })
  branch: Branch | null;

  @Column({ type: 'date', nullable: true })
  startDate: string | null;

  @Column({ type: 'date', nullable: true })
  endDate: string | null;

  @Column({ default: true })
  active: boolean;

  isValidOn(date: string): boolean {
    if (!this.active) return false;
    if (this.startDate && date < this.startDate) return false;
    if (this.endDate && date > this.endDate) return false;
    return true;
  }
}

/** Dòng hoa hồng bất biến, chốt khi hóa đơn thanh toán thành công (BR-08). */
@Entity('commission_lines')
export class CommissionLine extends BaseEntity {
  @ManyToOne(() => Employee, { eager: true })
  employee: Employee;

  @ManyToOne(() => Invoice, { onDelete: 'CASCADE' })
  invoice: Invoice;

  @Column()
  invoiceItemId: number;

  @Column({ length: 200 })
  serviceName: string;

  @Column({ type: 'enum', enum: AssignmentRole })
  role: AssignmentRole;

  /** Giá dịch vụ dùng làm cơ sở tính. */
  @Column(moneyColumn)
  baseAmount: number;

  /** Diễn giải cách tính, vd "Quỹ 10% × 70%". */
  @Column({ length: 200 })
  formula: string;

  @Column(moneyColumn)
  amount: number;

  @Index()
  @Column({ type: 'timestamptz' })
  earnedAt: Date;
}
