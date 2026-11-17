import { AppointmentStatus, InvoiceStatus, PaymentMethod, PaymentStatus, Role, SessionStatus } from '../common/enums';
import { BusinessRuleError } from '../common/business.error';

type PaymentLike = { method: PaymentMethod; amount: number; status: PaymentStatus };

/**
 * Quy tắc sửa sai hóa đơn (hủy kèm hoàn tiền, trả phiên/lịch về để lập hóa đơn mới).
 * Thuần, không truy cập CSDL, để BillingService dùng và unit test kiểm được.
 */
export const InvoiceRules = {
  /** Tiền khách đã trả thật (tiền mặt, chuyển khoản đã xác nhận) trừ phần đã hoàn; không tính cọc giữ cho lịch. */
  cashPaid(payments: PaymentLike[]): number {
    return payments
      .filter((p) => p.status === PaymentStatus.SUCCEEDED && p.method !== PaymentMethod.DEPOSIT)
      .reduce((s, p) => s + p.amount, 0);
  },

  /**
   * Kiểm tra hủy hóa đơn và trả về số tiền phải hoàn cho khách.
   * Hóa đơn đã thu tiền chỉ hủy được khi lễ tân xác nhận đã hoàn tiền (`refund`);
   * hóa đơn đã PAID (đã chốt hoa hồng, trừ kho) chỉ chủ salon được hủy.
   */
  planCancel(inv: { status: InvoiceStatus; payments: PaymentLike[] }, role: Role, refund: boolean): { refundAmount: number; wasPaid: boolean } {
    const wasPaid = inv.status === InvoiceStatus.PAID;
    if (wasPaid && role !== Role.OWNER) throw new BusinessRuleError('BR-10', 'Chỉ chủ salon được hủy hóa đơn đã thanh toán');
    const money = InvoiceRules.cashPaid(inv.payments ?? []);
    if (money > 0 && !refund) {
      throw new BusinessRuleError('BR-10', `Hóa đơn đã thu ${money.toLocaleString('vi-VN')} ₫ — chỉ hủy được kèm xác nhận đã hoàn tiền cho khách`);
    }
    return { refundAmount: Math.max(0, money), wasPaid };
  },

  /**
   * Trạng thái phiên và lịch hẹn sau khi hủy hóa đơn đã PAID: phiên về chờ thanh toán, lịch hẹn COMPLETED
   * về IN_SERVICE (trạng thái trước khi thanh toán) để mở lại phiên và hóa đơn mới chốt hoàn thành lần nữa.
   */
  statusAfterCancelPaid(appointment: AppointmentStatus | null): { session: SessionStatus; appointment: AppointmentStatus | null } {
    return {
      session: SessionStatus.AWAITING_PAYMENT,
      appointment: appointment === AppointmentStatus.COMPLETED ? AppointmentStatus.IN_SERVICE : appointment,
    };
  },

  /** Chỉ lập hóa đơn cho phiên đã hoàn tất phục vụ, đang chờ thanh toán (BR-11). */
  assertSessionBillable(status: SessionStatus): void {
    if (status !== SessionStatus.AWAITING_PAYMENT) throw new BusinessRuleError('BR-11', 'Cần hoàn tất phục vụ trước khi lập hóa đơn');
  },
};
