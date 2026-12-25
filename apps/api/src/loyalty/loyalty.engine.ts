import { BusinessRuleError } from '../common/business.error';

/** Hạng thành viên theo tổng chi tiêu (VND). Điểm và hạng dùng chung mọi chi nhánh (SL-16). */
export const LOYALTY_TIERS = [
  { tier: 'DIAMOND', label: 'Kim cương', minSpend: 30_000_000 },
  { tier: 'GOLD', label: 'Vàng', minSpend: 15_000_000 },
  { tier: 'SILVER', label: 'Bạc', minSpend: 5_000_000 },
  { tier: 'MEMBER', label: 'Thành viên', minSpend: 0 },
] as const;

export type LoyaltyTier = (typeof LOYALTY_TIERS)[number]['tier'];
export type LoyaltyTierInfo = (typeof LOYALTY_TIERS)[number];

/** 1 điểm cho mỗi 10.000 ₫ đã thanh toán; 1 điểm đổi được 1.000 ₫ giảm giá. */
export const VND_PER_POINT_EARNED = 10_000;
export const VND_PER_POINT_REDEEMED = 1_000;

export class LoyaltyEngine {
  /** Điểm cộng cho một hóa đơn đã thu đủ tiền (làm tròn xuống). */
  static earn(paidTotal: number): number {
    return Math.max(0, Math.floor((paidTotal ?? 0) / VND_PER_POINT_EARNED));
  }

  static tier(totalSpend: number): LoyaltyTierInfo {
    return LOYALTY_TIERS.find((t) => (totalSpend ?? 0) >= t.minSpend) ?? LOYALTY_TIERS[LOYALTY_TIERS.length - 1];
  }

  /** Hạng kế tiếp và số tiền còn phải chi để lên hạng; null nếu đã là hạng cao nhất. */
  static nextTier(totalSpend: number): { tier: LoyaltyTierInfo; missing: number } | null {
    const current = LOYALTY_TIERS.findIndex((t) => t.tier === LoyaltyEngine.tier(totalSpend).tier);
    if (current <= 0) return null;
    const next = LOYALTY_TIERS[current - 1];
    return { tier: next, missing: next.minSpend - (totalSpend ?? 0) };
  }

  /**
   * Kiểm tra một lần đổi điểm: phải là số nguyên dương, không vượt điểm đang có và không vượt giá trị hóa đơn
   * (mỗi điểm 1.000 ₫). Trả về số điểm dùng và số tiền giảm.
   */
  static planRedeem(requested: number, available: number, invoiceTotal: number): { points: number; discount: number } {
    if (!Number.isInteger(requested) || requested <= 0) throw new BusinessRuleError('LOYALTY', 'Số điểm đổi phải là số nguyên dương');
    if (requested > available) throw new BusinessRuleError('LOYALTY', `Khách chỉ còn ${available} điểm`);
    const discount = requested * VND_PER_POINT_REDEEMED;
    if (invoiceTotal <= 0) throw new BusinessRuleError('LOYALTY', 'Hóa đơn không còn gì để giảm bằng điểm');
    if (discount > invoiceTotal) {
      throw new BusinessRuleError('LOYALTY', `Hóa đơn chỉ còn ${invoiceTotal.toLocaleString('vi-VN')} ₫ — dùng tối đa ${Math.floor(invoiceTotal / VND_PER_POINT_REDEEMED)} điểm`);
    }
    return { points: requested, discount };
  }

  /**
   * Áp dụng biến động điểm có sổ nợ (`loyaltyPoints >= 0`, `loyaltyDebt >= 0`, luôn bảo toàn `points - debt`):
   * - Cộng/hoàn điểm (+): trừ nợ trước, phần dư mới vào số dư khả dụng.
   * - Thu hồi điểm (-): trừ số dư trước, phần thiếu ghi vào nợ để lần cộng/hoàn sau bù lại (chống in điểm miễn phí).
   */
  static applyLedgerDelta(points: number, debt: number, delta: number): { points: number; debt: number } {
    const net = points - debt + delta;
    return net >= 0 ? { points: net, debt: 0 } : { points: 0, debt: -net };
  }

  /**
   * Đánh giá chu kỳ năm (tụt hạng theo `annualSpend` & hết hạn điểm quá `pointsExpireAt`).
   */
  static evaluateAnnualLoyalty(
    state: { loyaltyPoints: number; totalSpend: number; annualSpend: number; pointsExpireAt: Date | null },
    now: Date,
  ): { expiredPoints: number; nextTier: LoyaltyTierInfo; resetAnnualSpend: boolean } {
    const expiredPoints = state.pointsExpireAt && state.pointsExpireAt <= now && state.loyaltyPoints > 0
      ? state.loyaltyPoints
      : 0;
    const nextTier = LoyaltyEngine.tier(state.annualSpend);
    return { expiredPoints, nextTier, resetAnnualSpend: true };
  }
}
