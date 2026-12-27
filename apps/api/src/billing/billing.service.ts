import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager, In, Not, Raw } from 'typeorm';
import { ServiceMaterial } from '../inventory/inventory.entities';
import { materialQuantityForHair } from '../inventory/hair-bom';
import { CommissionLine, Invoice, InvoiceItem, Payment, Promotion } from './billing.entities';
import { DiscountApprovalRequest, DiscountApprovalStatus } from './discount-approval.entity';
import { requiresDiscountApproval } from './accounting-helpers';
import { CommissionCalculator } from './commission.calculator';
import { PromotionEngine } from './promotion.engine';
import { InvoiceRules } from './invoice.rules';
import { PrepaidService } from './prepaid.service';
import { vietQrPayload } from './vietqr';
import { ServiceSession, ServiceSessionItem } from '../sessions/session.entities';
import { LoyaltyService } from '../loyalty/loyalty.module';
import { LoyaltyEngine } from '../loyalty/loyalty.engine';
import { Appointment } from '../appointments/appointment.entities';
import { Customer } from '../customers/customer.entity';
import { InventoryTransaction, Product } from '../inventory/inventory.entities';
import {
  AppointmentStatus, DepositStatus, InventoryTxType, InvoiceItemType, InvoiceStatus, PaymentMethod, PaymentStatus,
  ProductKind, PromotionType, Role, SessionItemStatus, SessionStatus,
} from '../common/enums';
import { Branch } from '../branches/branch.entity';
import { Employee } from '../employees/employee.entities';
import { entityRef } from '../common/value-objects';
import { SalonService } from '../catalog/service.entity';
import { AuthUser } from '../common/auth.decorators';
import { assertBranch } from '../common/branch-scope';
import { BusinessRuleError } from '../common/business.error';
import { BusinessRulesConfig } from '../common/business-rules.config';
import { AuditService, CodeService } from '../common/shared.services';
import { isValidVnDate, vnDateString, vnDayRange } from '../common/time';

export interface PaymentInput {
  method: PaymentMethod;
  amount: number;
  /** Mã giao dịch chuyển khoản / mã biên nhận. Trùng mã sẽ không ghi nhận lần 2 (BR-15). */
  reference?: string;
  /** Lễ tân đã xác nhận tiền về (với chuyển khoản). Tiền mặt luôn xác nhận ngay. */
  confirmed?: boolean;
}

@Injectable()
export class BillingService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly codes: CodeService,
    private readonly audit: AuditService,
    private readonly rules: BusinessRulesConfig,
    private readonly loyalty: LoyaltyService,
    private readonly prepaid: PrepaidService,
  ) {}

  async get(id: number, m: EntityManager = this.ds.manager) {
    const inv = await m.findOne(Invoice, { where: { id } });
    if (!inv) throw new NotFoundException('Không tìm thấy hóa đơn');
    return inv;
  }

  list(date?: string, status?: InvoiceStatus, branchId?: number | null) {
    const where: any = branchId ? { branch: { id: branchId } } : {};
    if (date) {
      if (!isValidVnDate(date)) throw new BadRequestException('Ngày không hợp lệ (YYYY-MM-DD)');
      const { from, to } = vnDayRange(date);
      where.createdAt = Raw((col) => `${col} >= :from AND ${col} < :to`, { from, to });
    }
    if (status) where.status = status;
    return this.ds.manager.find(Invoice, { where, order: { createdAt: 'DESC' }, take: 200 });
  }

  /**
   * Lập hóa đơn từ phiên phục vụ (FR-13): khóa phiên trước khi kiểm tra để không tạo 2 hóa đơn hoạt động,
   * chốt đơn giá thực tế (BR-07, FR-14), khóa gói trả trước và áp dụng khuyến mãi tốt nhất (mục 3.5).
   */
  async createFromSession(sessionId: number, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      await m.query('SELECT id FROM service_sessions WHERE id = $1 FOR UPDATE', [sessionId]);
      const session = await m.findOne(ServiceSession, { where: { id: sessionId } });
      if (!session) throw new NotFoundException('Không tìm thấy phiên phục vụ');
      const existing = await m.findOne(Invoice, { where: { session: { id: sessionId }, status: Not(InvoiceStatus.CANCELLED) } });
      if (existing) return existing;
      InvoiceRules.assertSessionBillable(session.status);
      const done = session.items.filter((i) => i.status === SessionItemStatus.DONE);
      const inv = m.create(Invoice, {
        code: await this.codes.next(`HD-${session.branch.code}`.slice(0, 14), m),
        session,
        branch: session.branch,
        customer: session.customer,
        status: InvoiceStatus.DRAFT,
        createdBy: user.employeeId ? entityRef<Employee>(user.employeeId) : null,
        items: done.map((i) =>
          m.create(InvoiceItem, { type: InvoiceItemType.SERVICE, refId: i.id, description: i.service.name, unitPrice: i.agreedPrice, quantity: 1, discount: 0 }),
        ),
      });
      // Dịch vụ đã có gói trả trước (khóa FOR UPDATE theo thứ tự id) thì không áp khuyến mãi (tránh giảm hai lần).
      const covered = await this.prepaid.planUse(m, session.customer?.id ?? null, done.map((i) => i.service.id), !!session.customer?.isAnonymous);
      await this.applyPromotion(inv, m, new Set(covered.keys()));
      const saved = await m.save(inv);
      const usedIdx = new Set<number>();
      for (const [idx, pkg] of covered) {
        if (await this.prepaid.consume(m, saved, saved.items[idx], pkg)) usedIdx.add(idx);
      }
      // Nếu có gói không trừ được (vừa hết hạn/vô hiệu), tính lại khuyến mãi để khách không mất ưu đãi.
      if (usedIdx.size < covered.size) await this.applyPromotion(saved, m, usedIdx);
      if (covered.size) await m.save(saved);
      await this.reconcileDeposit(saved, session, m);
      return this.get(saved.id, m);
    });
  }

  /**
   * Tiền cọc đã thu trừ vào hóa đơn bằng một Payment DEPOSIT (không để khách trả hai lần).
   * Tự cộng bù khi tổng hóa đơn tăng thêm (ví dụ thêm sản phẩm sau khi lập hóa đơn).
   */
  private async reconcileDeposit(inv: Invoice, session: ServiceSession | null, m: EntityManager) {
    const a = session?.appointment;
    if (!a || a.depositStatus !== DepositStatus.PAID || a.depositAmount <= 0) return;
    const existing = (await m.find(Payment, { where: { invoice: { id: inv.id }, method: PaymentMethod.DEPOSIT, status: PaymentStatus.SUCCEEDED } }))
      .reduce((s, p) => s + p.amount, 0);
    const target = Math.min(a.depositAmount, inv.total);
    const delta = target - existing;
    if (delta > 0) {
      await m.save(m.create(Payment, {
        invoice: inv, method: PaymentMethod.DEPOSIT, amount: delta,
        reference: existing === 0 ? `DEP-${a.code}-${inv.code}` : `DEP-${a.code}-${inv.code}-${randomUUID().slice(0, 8)}`,
        status: PaymentStatus.SUCCEEDED, confirmedAt: new Date(), recordedBy: null,
      }));
    }
    if (existing === 0 && target < a.depositAmount) {
      await this.audit.log(null, 'DEPOSIT_EXCESS', 'Invoice', inv.id, `Cọc ${a.depositAmount} của ${a.code} lớn hơn hóa đơn ${inv.code} (${inv.total}) — cần hoàn ${a.depositAmount - target} cho khách`, null, null, m);
    }
  }

  private async applyPromotion(inv: Invoice, m: EntityManager, skip = new Set<number>()) {
    const promos = await m.find(Promotion, { where: { active: true } });
    const serviceLines = inv.items.filter((i) => i.type === InvoiceItemType.SERVICE);
    const sessionItems = inv.session ? await m.findBy(ServiceSessionItem, { id: In(serviceLines.map((l) => l.refId)) }) : [];
    const result = PromotionEngine.best(
      inv.customer,
      promos,
      serviceLines.map((l, idx) => ({ key: idx, category: sessionItems.find((s) => s.id === l.refId)?.service.category ?? '', amount: l.unitPrice * l.quantity })).filter((l) => !skip.has(l.key)),
      vnDateString(new Date()),
      undefined,
      undefined,
      inv.branch?.id ?? null,
    );
    inv.items.forEach((i) => (i.discount = 0));
    serviceLines.forEach((l, idx) => (l.discount = result.discounts.get(idx) ?? 0));
    inv.promotionName = result.promotion?.name ?? null;
    inv.promotionId = result.promotion?.id ?? null;
    inv.recalculate();
  }

  async addProduct(invoiceId: number, productId: number, quantity: number, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      await m.query('SELECT id FROM invoices WHERE id = $1 FOR UPDATE', [invoiceId]);
      const inv = await this.get(invoiceId, m);
      if (!inv.isEditable()) throw new BusinessRuleError('BR-10', 'Hóa đơn đã chốt hoặc đã hủy');
      const p = await m.findOneBy(Product, { id: productId });
      if (!p || p.kind !== ProductKind.RETAIL || !p.active) throw new BusinessRuleError('INVENTORY', 'Sản phẩm không bán lẻ');
      if (inv.branch && p.branch?.id !== inv.branch.id) throw new BusinessRuleError('BR-09', `"${p.name}" thuộc kho chi nhánh khác`);
      const line = inv.items.find((i) => i.type === InvoiceItemType.PRODUCT && i.refId === p.id);
      const wanted = quantity + (line?.quantity ?? 0);
      if (!this.rules.allowNegativeStock && p.stock < wanted) throw new BusinessRuleError('BR-09', `Không đủ tồn kho "${p.name}" (còn ${p.stock})`);
      if (line) line.quantity = wanted;
      else inv.items.push(m.create(InvoiceItem, { type: InvoiceItemType.PRODUCT, refId: p.id, description: p.name, unitPrice: p.price, quantity, discount: 0 }));
      inv.recalculate();
      await m.save(inv);
      await this.reconcileDeposit(inv, inv.session, m);
      await this.audit.log(user, 'INVOICE_ITEM_ADD', 'Invoice', invoiceId, `Thêm ${quantity} "${p.name}" vào ${inv.code}`, null, null, m);
      return this.get(invoiceId, m);
    });
  }

  async removeItem(invoiceId: number, itemId: number, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      // Khóa hóa đơn trước khi đọc: hai request xóa cùng lúc không được hoàn điểm hai lần.
      await m.query('SELECT id FROM invoices WHERE id = $1 FOR UPDATE', [invoiceId]);
      const inv = await this.get(invoiceId, m);
      if (!inv.isEditable()) throw new BusinessRuleError('BR-10', 'Hóa đơn đã chốt hoặc đã hủy');
      const item = inv.items.find((i) => i.id === itemId);
      if (!item) throw new NotFoundException('Không có dòng này');
      if (item.type === InvoiceItemType.SERVICE) throw new BusinessRuleError('FR-09', 'Bỏ dịch vụ ở phiên phục vụ, không xóa trực tiếp trên hóa đơn');
      const { remainingItems, subtotal: nextSub, total: nextTotal } = inv.previewTotalsWithout(itemId);
      const paid = inv.paidAmount();
      if (nextSub < 0) {
        throw new BusinessRuleError('BR-06', 'Không thể bỏ dòng này vì các khoản giảm giá/đổi điểm/voucher còn lại vượt quá tổng hóa đơn');
      }
      if (nextTotal < paid) {
        throw new BusinessRuleError('BR-06', `Tổng sau khi bỏ dòng (${nextTotal.toLocaleString('vi-VN')} ₫) thấp hơn số đã thu (${paid.toLocaleString('vi-VN')} ₫)`);
      }
      // Xóa dòng đổi điểm thì phải trả lại điểm cho khách, nếu không khách mất điểm mà không được giảm giá (SL-16).
      if (item.type === InvoiceItemType.ADJUSTMENT && inv.pointsAdjustmentItemId === item.id) {
        await this.loyalty.refundRedeemed(m, inv);
        inv.pointsRedeemed = 0;
        inv.pointsAdjustmentItemId = null;
      }
      await this.prepaid.release(m, item);
      await m.delete(InvoiceItem, { id: itemId });
      inv.items = remainingItems;
      inv.recalculate();
      if (item.type === InvoiceItemType.PACKAGE_USE) {
        await this.applyPromotion(inv, m);
      }
      await m.save(inv);
      await this.audit.log(user, 'INVOICE_ITEM_REMOVE', 'Invoice', invoiceId, `Bỏ "${item.description}" khỏi ${inv.code}`, null, null, m);
      return inv.status === InvoiceStatus.PENDING ? this.finalizeIfPaid(invoiceId, m) : this.get(invoiceId, m);
    });
  }

  /** Chốt hóa đơn nháp. Hóa đơn không còn gì phải thu (khuyến mãi 100%, giá 0đ, đã trừ cọc đủ) hoàn tất ngay. */
  async submit(invoiceId: number) {
    return this.ds.transaction(async (m) => {
      await m.query('SELECT id FROM invoices WHERE id = $1 FOR UPDATE', [invoiceId]);
      const inv = await this.get(invoiceId, m);
      if (inv.status !== InvoiceStatus.DRAFT) throw new BusinessRuleError('LIFECYCLE', 'Chỉ chốt được hóa đơn nháp');
      inv.transitionTo(InvoiceStatus.PENDING);
      await m.update(Invoice, inv.id, { status: inv.status });
      return this.finalizeIfPaid(inv.id, m);
    });
  }

  /**
   * Hủy hóa đơn. Hóa đơn đã thu tiền chỉ hủy được kèm hoàn tiền (`refund`): ghi một giao dịch REFUND âm,
   * còn tiền cọc quay về lịch hẹn để hóa đơn mới trừ lại. Hóa đơn đã PAID (đã chốt hoa hồng, trừ kho) chỉ chủ
   * salon hủy được và hệ thống đảo toàn bộ ghi nhận; phiên về chờ thanh toán, lịch hẹn thôi COMPLETED để lập hóa đơn mới.
   */
  async cancel(invoiceId: number, reason: string, user: AuthUser, refund = false) {
    return this.ds.transaction(async (m) => {
      await m.query('SELECT id FROM invoices WHERE id = $1 FOR UPDATE', [invoiceId]);
      const inv = await this.get(invoiceId, m);
      if (inv.status === InvoiceStatus.CANCELLED) return inv;
      const { refundAmount: money, wasPaid } = InvoiceRules.planCancel(inv, user.role, refund);
      const now = new Date();
      await this.prepaid.releaseAll(m, inv);
      if (money > 0) {
        await m.save(m.create(Payment, {
          invoice: inv, method: PaymentMethod.REFUND, amount: -money, reference: `REFUND-${inv.code}-${now.getTime()}`,
          status: PaymentStatus.SUCCEEDED, confirmedAt: now, recordedBy: user.employeeId ? entityRef<Employee>(user.employeeId) : null,
        }));
      }
      // Giao dịch còn treo và khoản cọc đã trừ đều mất hiệu lực cùng hóa đơn.
      await m.query(`UPDATE payments SET status = 'CANCELLED' WHERE "invoiceId" = $1 AND (status IN ('PROCESSING', 'INITIATED') OR (method = 'DEPOSIT' AND status = 'SUCCEEDED'))`, [inv.id]);
      if (wasPaid) await this.reversePaid(inv, user, m);
      // Điểm khách đã đổi trên hóa đơn này được trả lại dù hóa đơn đã thu tiền hay chưa (SL-16).
      await this.loyalty.refundRedeemed(m, inv);
      const previousStatus = inv.status;
      inv.transitionTo(InvoiceStatus.CANCELLED);
      await m.update(Invoice, inv.id, { status: inv.status, cancelReason: reason });
      await this.audit.log(user, 'INVOICE_CANCEL', 'Invoice', invoiceId, `Hủy hóa đơn ${inv.code}${money > 0 ? `, hoàn ${money}` : ''}${wasPaid ? ' (đã thanh toán, đảo hoa hồng/kho)' : ''}: ${reason}`, { total: inv.total, status: previousStatus }, null, m);
      return this.get(invoiceId, m);
    });
  }

  /** Đảo ghi nhận của hóa đơn đã PAID: hoa hồng, kho, lượt ghé, trạng thái phiên. */
  private async reversePaid(inv: Invoice, user: AuthUser, m: EntityManager) {
    const now = new Date();
    await this.prepaid.voidOnCancel(m, inv);
    const lines = await m.find(CommissionLine, { where: { invoice: { id: inv.id } } });
    for (const l of lines.filter((x) => x.amount > 0 || x.baseAmount > 0)) {
      await m.save(m.create(CommissionLine, {
        employee: entityRef<Employee>(l.employee.id), invoice: inv, invoiceItemId: l.invoiceItemId, serviceName: l.serviceName,
        role: l.role, baseAmount: -l.baseAmount, formula: `Đảo do hủy hóa đơn ${inv.code}`, amount: -l.amount, earnedAt: now,
      }));
    }
    const moves = await m.find(InventoryTransaction, { where: { reference: inv.code, type: In([InventoryTxType.SALE, InventoryTxType.USAGE]) } });
    for (const t of moves) {
      await m.query('SELECT id FROM products WHERE id = $1 FOR UPDATE', [t.product.id]);
      const p = await m.findOneByOrFail(Product, { id: t.product.id });
      p.stock -= t.quantity;
      await m.save(p);
      await m.save(m.create(InventoryTransaction, { product: p, type: InventoryTxType.ADJUSTMENT, quantity: -t.quantity, stockAfter: p.stock, unitCost: t.unitCost ?? 0, reference: inv.code, note: `Hoàn kho do hủy hóa đơn ${inv.code}`, recordedBy: user.employeeId ? entityRef<Employee>(user.employeeId) : null }));
    }
    if (inv.customer) {
      // Khóa hồ sơ khách trước khi đọc rồi ghi: không ghi đè điểm mà giao dịch khác vừa thay đổi.
      await this.loyalty.lockCustomer(m, inv.customer.id);
      const c = await m.findOneByOrFail(Customer, { id: inv.customer.id });
      c.visitCount = Math.max(0, c.visitCount - 1);
      if (inv.promotionId && (await m.findOneBy(Promotion, { id: inv.promotionId }))?.firstVisitOnly) c.firstVisitPromoUsed = false;
      await m.save(c);
      await this.loyalty.reverseForInvoice(m, inv);
    }
    if (inv.session) {
      // Phiên về chờ thanh toán, lịch hẹn thôi COMPLETED: mở lại phiên / lập hóa đơn mới được, thanh toán lại thì hoàn thành lần nữa.
      const s = await m.findOneByOrFail(ServiceSession, { id: inv.session.id });
      const next = InvoiceRules.statusAfterCancelPaid(s.appointment?.status ?? null);
      s.transitionTo(next.session);
      await m.update(ServiceSession, s.id, { status: s.status });
      if (s.appointment && next.appointment && next.appointment !== s.appointment.status) {
        await m.update(Appointment, s.appointment.id, { status: next.appointment });
      }
    }
  }

  /** Dòng điều chỉnh thủ công (giảm giá > 0 không áp dụng khuyến mãi, hoặc phụ thu), bắt buộc có lý do và ghi audit (FR-13). */
  async addAdjustment(invoiceId: number, dto: { description: string; amount: number }, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      await m.query('SELECT id FROM invoices WHERE id = $1 FOR UPDATE', [invoiceId]);
      const inv = await this.get(invoiceId, m);
      if (
        user.role === Role.RECEPTIONIST
        && dto.amount < 0
        && requiresDiscountApproval(Math.abs(dto.amount), inv.subtotal, this.rules.discountApprovalThreshold, this.rules.discountApprovalPercent)
      ) {
        const req = await m.save(m.create(DiscountApprovalRequest, {
          invoice: inv,
          branch: inv.branch,
          requestedBy: user.employeeId ? entityRef<Employee>(user.employeeId) : null,
          amount: Math.abs(dto.amount),
          description: dto.description.trim(),
          status: DiscountApprovalStatus.PENDING,
        }));
        await this.audit.log(user, 'DISCOUNT_REQUEST', 'DiscountApprovalRequest', req.id, `Yêu cầu duyệt giảm ${req.amount} trên ${inv.code}: ${req.description}`, null, null, m);
        throw new BusinessRuleError(
          'APPROVAL_REQUIRED',
          `Mức giảm ${Math.abs(dto.amount).toLocaleString('vi-VN')} ₫ vượt ngưỡng — đã tạo yêu cầu duyệt #${req.id} gửi quản lý/chủ salon`,
        );
      }
      const before = inv.total;
      const item = inv.addAdjustment(dto.description, dto.amount);
      await m.save(inv);
      await this.audit.log(user, 'INVOICE_ADJUST', 'Invoice', invoiceId, `${dto.amount < 0 ? 'Giảm' : 'Phụ thu'} ${Math.abs(dto.amount)} trên ${inv.code}: ${item.description}`, { total: before }, { total: inv.total }, m);
      if (dto.amount > 0) await this.reconcileDeposit(inv, inv.session, m);
      // Hóa đơn đang chờ thu mà giảm giá đúng bằng số đã thu thì hoàn tất luôn.
      return inv.status === InvoiceStatus.PENDING ? this.finalizeIfPaid(invoiceId, m) : this.get(invoiceId, m);
    });
  }

  /** Ghi nhận tiền tip cho thợ trên hóa đơn (tách khỏi doanh thu dịch vụ). */
  async setTip(invoiceId: number, amount: number, recipientId: number | null | undefined, user: AuthUser) {
    if (!Number.isInteger(amount) || amount < 0) throw new BusinessRuleError('BR-06', 'Tiền tip phải là số nguyên không âm');
    return this.ds.transaction(async (m) => {
      const inv = await this.get(invoiceId, m);
      assertBranch(user, inv.branch?.id);
      if (inv.status === InvoiceStatus.CANCELLED) throw new BusinessRuleError('BR-10', 'Không thể ghi nhận tip trên hóa đơn đã hủy');
      inv.tipAmount = amount;
      inv.tipRecipientId = recipientId ?? null;
      await m.update(Invoice, inv.id, { tipAmount: inv.tipAmount, tipRecipientId: inv.tipRecipientId });
      await this.audit.log(user, 'INVOICE_TIP', 'Invoice', invoiceId, `Ghi nhận tip ${amount} ₫ trên ${inv.code}`, null, { amount, recipientId }, m);
      return this.get(invoiceId, m);
    });
  }

  /**
   * Đổi điểm tích lũy thành giảm giá trên hóa đơn chưa chốt (SL-16). Điểm trừ ngay và ghi thành dòng điều
   * chỉnh âm để kế toán thấy rõ; hủy hóa đơn hoặc xóa dòng đổi điểm thì điểm được trả lại. Nếu hóa đơn đã
   * thu đủ tiền (kể cả trường hợp đổi điểm làm tổng về 0) thì hoàn tất thanh toán ngay trong cùng giao dịch.
   */
  async redeemPoints(invoiceId: number, points: number, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      await m.query('SELECT id FROM invoices WHERE id = $1 FOR UPDATE', [invoiceId]);
      const inv = await this.get(invoiceId, m);
      if (!inv.isEditable()) throw new BusinessRuleError('LOYALTY', 'Hóa đơn đã chốt hoặc đã hủy');
      if (!inv.customer || inv.customer.isAnonymous) throw new BusinessRuleError('LOYALTY', 'Hóa đơn cần gắn khách hàng thành viên để đổi điểm');
      if (inv.pointsAdjustmentItemId) throw new BusinessRuleError('LOYALTY', 'Hóa đơn đã đổi điểm — xóa dòng đổi điểm nếu muốn đổi số điểm khác');
      // Khóa hồ sơ khách: số dư điểm dùng chung mọi chi nhánh nên phải tuần tự hóa mọi lần đổi.
      await m.query('SELECT id FROM customers WHERE id = $1 FOR UPDATE', [inv.customer.id]);
      const c = await m.findOneByOrFail(Customer, { id: inv.customer.id });
      const plan = LoyaltyEngine.planRedeem(points, c.loyaltyPoints, inv.total);
      c.loyaltyPoints -= plan.points;
      await m.save(c);
      inv.pointsRedeemed += plan.points;
      const line = inv.addAdjustment(`Đổi ${plan.points} điểm tích lũy`, -plan.discount);
      await m.save(inv);
      if (line.id && !inv.pointsAdjustmentItemId) {
        inv.pointsAdjustmentItemId = line.id;
        await m.update(Invoice, inv.id, { pointsAdjustmentItemId: line.id });
      }
      await this.audit.log(
        user, 'LOYALTY_REDEEM', 'Invoice', inv.id,
        `Đổi ${plan.points} điểm giảm ${plan.discount} ₫ trên ${inv.code} (còn ${c.loyaltyPoints} điểm)`,
        { points: c.loyaltyPoints + plan.points, total: inv.total + plan.discount }, { points: c.loyaltyPoints, total: inv.total }, m,
      );
      // Chỉ tự chốt thanh toán khi hóa đơn đã submit (PENDING); hóa đơn DRAFT giữ nguyên để lễ tân tiếp tục chỉnh sửa.
      const invoice = inv.status === InvoiceStatus.PENDING ? await this.finalizeIfPaid(invoiceId, m) : await this.get(invoiceId, m);
      return { invoice, loyalty: await this.loyalty.ofCustomer(c.id, m), redeemed: plan };
    });
  }

  /** Bán gói dịch vụ trả trước cho khách của hóa đơn chưa chốt; gói có hiệu lực khi hóa đơn thanh toán đủ. */
  async sellPackage(invoiceId: number, packageId: number, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      await m.query('SELECT id FROM invoices WHERE id = $1 FOR UPDATE', [invoiceId]);
      const inv = await this.get(invoiceId, m);
      const p = await this.prepaid.sellPackage(m, inv, packageId);
      await this.audit.log(user, 'PACKAGE_SELL', 'Invoice', invoiceId, `Bán gói "${p.name}" ${p.price} ₫ trên ${inv.code}`, null, null, m);
      return this.get(invoiceId, m);
    });
  }

  /** Áp voucher quà tặng vào hóa đơn chưa chốt. Giảm về 0 thì hoàn tất thanh toán luôn (hóa đơn đã chốt). */
  async applyVoucher(invoiceId: number, code: string, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      await m.query('SELECT id FROM invoices WHERE id = $1 FOR UPDATE', [invoiceId]);
      const inv = await this.get(invoiceId, m);
      const { voucher, discount } = await this.prepaid.applyVoucher(m, inv, code);
      await this.audit.log(user, 'VOUCHER_APPLY', 'Invoice', invoiceId, `Áp voucher ${voucher.code} giảm ${discount} ₫ trên ${inv.code}`, null, null, m);
      return inv.status === InvoiceStatus.PENDING ? this.finalizeIfPaid(invoiceId, m) : this.get(invoiceId, m);
    });
  }

  /** Dữ liệu QR đặt cọc VietQR của lịch đang chờ cọc (khách đặt lịch chưa đăng nhập cũng xem được). Chưa cấu hình tài khoản thì 404. */
  async depositQr(code: string) {
    const a = await this.ds.manager.findOneBy(Appointment, { code });
    const bankBin = process.env.VIETQR_BANK_BIN?.trim();
    const accountNo = process.env.VIETQR_ACCOUNT_NO?.trim();
    const active = !!a && [AppointmentStatus.BOOKED, AppointmentStatus.CONFIRMED, AppointmentStatus.LATE].includes(a.status);
    if (!active || a!.depositStatus !== DepositStatus.REQUIRED || a!.depositAmount <= 0 || !bankBin || !accountNo) {
      throw new NotFoundException('Không có QR đặt cọc cho lịch này');
    }
    const content = a.code;
    return {
      payload: vietQrPayload({ bankBin, accountNo, amount: a.depositAmount, content }),
      amount: a.depositAmount, content, accountNo, accountName: process.env.VIETQR_ACCOUNT_NAME?.trim() ?? '',
    };
  }

  /** Ghi nhận thanh toán (FR-15). Idempotent theo `reference` (BR-15). */
  async pay(invoiceId: number, input: PaymentInput, user: AuthUser) {
    if (input.amount <= 0) throw new BusinessRuleError('BR-06', 'Số tiền phải lớn hơn 0');
    if (input.method !== PaymentMethod.CASH && input.method !== PaymentMethod.TRANSFER) throw new BusinessRuleError('BR-06', 'Phương thức thanh toán không hợp lệ');
    return this.ds.transaction(async (m) => {
      await m.query('SELECT id FROM invoices WHERE id = $1 FOR UPDATE', [invoiceId]);
      const inv = await this.get(invoiceId, m);
      if (inv.status === InvoiceStatus.CANCELLED) throw new BusinessRuleError('BR-10', 'Không thể thanh toán hóa đơn đã hủy');
      const reference = input.reference?.trim() || `${input.method}-${inv.code}-${randomUUID().slice(0, 12)}`;
      const dup = await m.findOne(Payment, { where: { reference }, relations: { invoice: true } });
      if (dup) {
        if (dup.invoice?.id !== inv.id || dup.amount !== input.amount || dup.method !== input.method) {
          throw new BusinessRuleError('BR-15', 'Mã giao dịch đã được sử dụng cho một giao dịch khác');
        }
        return { invoice: inv, payment: dup, duplicate: true };
      }
      if (inv.status === InvoiceStatus.PAID) throw new BusinessRuleError('BR-15', 'Hóa đơn đã thanh toán đủ');
      const remaining = inv.total - inv.paidAmount();
      if (input.amount > remaining) throw new BusinessRuleError('BR-06', `Số tiền vượt phần còn phải thu (${remaining.toLocaleString('vi-VN')} ₫)`);
      const confirmed = input.method === PaymentMethod.CASH || input.confirmed === true;
      const payment = await m.save(
        m.create(Payment, {
          invoice: inv,
          method: input.method,
          amount: input.amount,
          reference,
          status: confirmed ? PaymentStatus.SUCCEEDED : PaymentStatus.PROCESSING,
          confirmedAt: confirmed ? new Date() : null,
          recordedBy: user.employeeId ? entityRef<Employee>(user.employeeId) : null,
        }),
      );
      // Không save(inv): quan hệ payments không cascade, save sẽ gỡ khóa ngoại của giao dịch mới
      if (inv.status === InvoiceStatus.DRAFT) {
        inv.transitionTo(InvoiceStatus.PENDING);
        await m.update(Invoice, inv.id, { status: inv.status });
      }
      const fresh = await this.finalizeIfPaid(inv.id, m);
      return { invoice: fresh, payment, duplicate: false };
    });
  }

  /** Lễ tân xác nhận đã thấy tiền chuyển khoản về / hoặc báo giao dịch thất bại. */
  async resolvePayment(paymentId: number, success: boolean, user: AuthUser) {
    return this.ds.transaction(async (m) => {
      const [row] = await m.query('SELECT "invoiceId" FROM payments WHERE id = $1', [paymentId]);
      if (!row) throw new NotFoundException('Không tìm thấy giao dịch');
      const invoiceId: number = row.invoiceId;
      await m.query('SELECT id FROM invoices WHERE id = $1 FOR UPDATE', [invoiceId]);
      const p = await m.findOneByOrFail(Payment, { id: paymentId });
      const inv = await this.get(invoiceId, m);
      assertBranch(user, inv.branch?.id);
      if (p.status !== PaymentStatus.PROCESSING && p.status !== PaymentStatus.INITIATED) return { payment: p, invoice: inv };
      if (success && ![InvoiceStatus.DRAFT, InvoiceStatus.PENDING].includes(inv.status)) {
        throw new BusinessRuleError('BR-15', `Hóa đơn ${inv.code} đã ${inv.status === InvoiceStatus.PAID ? 'thanh toán đủ' : 'hủy'} — không ghi nhận thêm. Đánh dấu giao dịch thất bại và hoàn tiền cho khách nếu đã nhận.`);
      }
      if (success && p.amount > inv.total - inv.paidAmount()) {
        throw new BusinessRuleError('BR-15', 'Giao dịch vượt phần còn phải thu của hóa đơn — đánh dấu thất bại và hoàn tiền thừa cho khách');
      }
      p.status = success ? PaymentStatus.SUCCEEDED : PaymentStatus.FAILED;
      p.confirmedAt = success ? new Date() : null;
      await m.save(p);
      await this.audit.log(user, success ? 'PAYMENT_CONFIRM' : 'PAYMENT_FAIL', 'Payment', p.id, `${success ? 'Xác nhận' : 'Thất bại'} giao dịch ${p.reference}`, null, null, m);
      return { payment: p, invoice: await this.finalizeIfPaid(invoiceId, m) };
    });
  }

  /**
   * Khi đã nhận đủ tiền: hóa đơn PAID, phiên & lịch hoàn thành, cập nhật lịch sử khách,
   * trừ kho sản phẩm bán và vật tư theo định mức, chốt dòng hoa hồng bất biến — tất cả trong một giao dịch (NFR-12).
   */
  async finalizeIfPaid(invoiceId: number, m: EntityManager) {
    const inv = await this.get(invoiceId, m);
    if (inv.status === InvoiceStatus.PAID || inv.status === InvoiceStatus.CANCELLED || inv.paidAmount() < inv.total) return inv;
    const now = new Date();
    inv.transitionTo(InvoiceStatus.PAID);
    inv.paidAt = now;
    await m.update(Invoice, inv.id, { status: inv.status, paidAt: now });
    // Chuyển khoản còn treo của hóa đơn đã thu đủ: hủy để lễ tân không xác nhận nhầm thành thu thừa.
    await m.query(`UPDATE payments SET status = 'CANCELLED' WHERE "invoiceId" = $1 AND status IN ('PROCESSING', 'INITIATED')`, [inv.id]);

    if (inv.session) {
      const s = await m.findOneByOrFail(ServiceSession, { id: inv.session.id });
      s.transitionTo(SessionStatus.COMPLETED);
      await m.save(s);
      if (s.appointment) {
        const a = await m.findOneByOrFail(Appointment, { id: s.appointment.id });
        if (a.canTransitionTo(AppointmentStatus.COMPLETED)) {
          a.transitionTo(AppointmentStatus.COMPLETED);
          await m.save(a);
        }
      }
      // Hoa hồng: dùng cấu hình đã chốt trên dòng phiên lúc thêm dịch vụ (BR-08)
      for (const line of inv.items.filter((i) => i.type === InvoiceItemType.SERVICE)) {
        const item = s.items.find((x) => x.id === line.refId);
        if (!item) continue;
        const results = CommissionCalculator.compute(
          { ...item.commissionConfig(), price: line.lineTotal() },
          item.assignments.map((a) => ({ employeeId: a.employee.id, role: a.role, shareOverride: a.shareOverride, fixedFeeOverride: a.fixedFeeOverride, personalRate: a.employee.commissionRate })),
        );
        for (const r of results) {
          await m.save(m.create(CommissionLine, {
            employee: entityRef<Employee>(r.employeeId), invoice: inv, invoiceItemId: line.id, serviceName: line.description,
            role: r.role, baseAmount: line.lineTotal(), formula: r.formula, amount: r.amount, earnedAt: now,
          }));
        }
        await this.consumeMaterials(m, item.service.id, item.service.name, inv, s);
      }
    }
    // Kho: trừ sản phẩm bán lẻ (BR-09)
    for (const line of inv.items.filter((i) => i.type === InvoiceItemType.PRODUCT)) {
      await m.query('SELECT id FROM products WHERE id = $1 FOR UPDATE', [line.refId]);
      const p = await m.findOneByOrFail(Product, { id: line.refId });
      if (!this.rules.allowNegativeStock && p.stock < line.quantity) throw new BusinessRuleError('BR-09', `Không đủ tồn kho "${p.name}"`);
      p.stock -= line.quantity;
      await m.save(p);
      await m.save(m.create(InventoryTransaction, { product: p, type: InventoryTxType.SALE, quantity: -line.quantity, stockAfter: p.stock, unitCost: p.avgUnitCost ?? 0, reference: inv.code }));
    }
    // Khách hàng
    if (inv.customer && !inv.customer.isAnonymous) {
      // Khóa hồ sơ khách trước khi đọc rồi ghi: không ghi đè điểm mà giao dịch khác vừa thay đổi.
      await this.loyalty.lockCustomer(m, inv.customer.id);
      const c = await m.findOneByOrFail(Customer, { id: inv.customer.id });
      c.recordVisit(now);
      if (inv.promotionId && (await m.findOneBy(Promotion, { id: inv.promotionId }))?.firstVisitOnly) c.firstVisitPromoUsed = true;
      await m.save(c);
    }
    await this.prepaid.grantOnPaid(m, inv, now);
    // Tích điểm + nâng hạng thành viên (SL-16)
    await this.loyalty.earnForInvoice(m, inv);
    return this.get(invoiceId, m);
  }

  /**
   * Trừ vật tư theo định mức của dịch vụ đã làm (FR-18). Dịch vụ đã thực hiện nên không chặn thanh toán khi kho thiếu:
   * trừ đến hết tồn và ghi nhật ký phần thiếu để chủ salon kiểm kê.
   */
  private async consumeMaterials(m: EntityManager, serviceId: number, serviceName: string, invoice: Invoice, session?: ServiceSession | null) {
    const mats = await m.find(ServiceMaterial, { where: { service: { id: serviceId } } });
    for (const mat of mats) {
      // Định mức khai báo theo một dòng sản phẩm; chi nhánh khác thì trừ dòng cùng mã SKU của chi nhánh đó (SL-07).
      const target = invoice.branch && mat.product.branch?.id !== invoice.branch.id
        ? await m.findOne(Product, { where: { sku: mat.product.sku, branch: { id: invoice.branch.id } } })
        : mat.product;
      if (!target) continue;
      await m.query('SELECT id FROM products WHERE id = $1 FOR UPDATE', [target.id]);
      const p = await m.findOneByOrFail(Product, { id: target.id });
      const reference = invoice.code;
      const requiredQty = materialQuantityForHair(
        mat.quantity,
        mat.scalesWithHair ?? false,
        session?.hairLength,
        session?.hairThickness,
      );
      const use = this.rules.allowNegativeStock ? requiredQty : Math.min(requiredQty, Math.max(0, p.stock));
      if (use > 0) {
        p.stock -= use;
        await m.save(p);
        await m.save(m.create(InventoryTransaction, { product: p, type: InventoryTxType.USAGE, quantity: -use, stockAfter: p.stock, unitCost: p.avgUnitCost ?? 0, reference, note: `Định mức "${serviceName}"${mat.scalesWithHair ? ` (${session?.hairLength ?? 'MEDIUM'}/${session?.hairThickness ?? 'NORMAL'})` : ''}` }));
      }
      if (use < requiredQty) await this.audit.log(null, 'MATERIAL_SHORT', 'Product', p.id, `Thiếu "${p.name}" cho "${serviceName}" (${reference}): cần ${requiredQty}, trừ ${use}`, null, null, m);
    }
  }

  // ---------------------------------------------------------------- Hoa hồng

  async commissionsOf(employeeId: number, from: string, to: string) {
    if (!isValidVnDate(from) || !isValidVnDate(to)) throw new BadRequestException('Khoảng ngày không hợp lệ (YYYY-MM-DD)');
    const lines = await this.ds.manager.find(CommissionLine, {
      where: {
        employee: { id: employeeId },
        earnedAt: Raw((col) => `${col} >= :from AND ${col} < :to`, { from: vnDayRange(from).from, to: vnDayRange(to).to }),
      },
      relations: { invoice: true },
      order: { earnedAt: 'DESC' },
    });
    return {
      total: lines.reduce((s, l) => s + l.amount, 0),
      lines: lines.map((l) => ({ id: l.id, earnedAt: l.earnedAt, invoiceCode: l.invoice.code, serviceName: l.serviceName, role: l.role, baseAmount: l.baseAmount, formula: l.formula, amount: l.amount })),
    };
  }

  // ---------------------------------------------------------------- Khuyến mãi

  listPromotions() {
    return this.ds.manager.find(Promotion, { order: { id: 'DESC' } });
  }

  async savePromotion(data: Partial<Promotion> & { branchId?: number | null }, user: AuthUser, id?: number) {
    const repo = this.ds.getRepository(Promotion);
    const p = id ? await repo.findOneBy({ id }) : repo.create();
    if (!p) throw new NotFoundException('Không tìm thấy khuyến mãi');
    const { branchId, ...rest } = data;
    Object.assign(p, rest);
    if (branchId !== undefined) {
      p.branch = branchId ? entityRef<Branch>(branchId) : null;
    }
    if (p.startDate === '') p.startDate = null;
    if (p.endDate === '') p.endDate = null;
    if (p.startDate && !isValidVnDate(p.startDate)) throw new BusinessRuleError('PROMO', 'Ngày bắt đầu không hợp lệ (YYYY-MM-DD)');
    if (p.endDate && !isValidVnDate(p.endDate)) throw new BusinessRuleError('PROMO', 'Ngày kết thúc không hợp lệ (YYYY-MM-DD)');
    if (p.value < 0) throw new BusinessRuleError('BR-06', 'Giá trị khuyến mãi không được âm');
    if (p.type === PromotionType.PERCENT && p.value > 100) throw new BusinessRuleError('BR-06', 'Khuyến mãi theo % không vượt quá 100');
    if (p.startDate && p.endDate && p.startDate > p.endDate) throw new BusinessRuleError('PROMO', 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc');
    if (p.serviceCategory && !(await this.ds.manager.findOneBy(SalonService, { category: p.serviceCategory }))) {
      throw new BusinessRuleError('PROMO', `Nhóm dịch vụ "${p.serviceCategory}" không tồn tại`);
    }
    const saved = await repo.save(p);
    await this.audit.log(user, id ? 'PROMOTION_UPDATE' : 'PROMOTION_CREATE', 'Promotion', saved.id, `${id ? 'Sửa' : 'Tạo'} khuyến mãi "${saved.name}"`);
    return saved;
  }
}
