import { BusinessRuleError } from '../common/business.error';
import { LOYALTY_TIERS, LoyaltyEngine } from './loyalty.engine';

describe('LoyaltyEngine (SL-16: tích điểm và hạng thành viên)', () => {
  describe('cộng điểm theo số tiền thanh toán', () => {
    it('1 điểm cho mỗi 10.000 ₫, làm tròn xuống', () => {
      expect(LoyaltyEngine.earn(500_000)).toBe(50);
      expect(LoyaltyEngine.earn(9_999)).toBe(0);
      expect(LoyaltyEngine.earn(10_000)).toBe(1);
      expect(LoyaltyEngine.earn(15_500)).toBe(1);
    });

    it('hóa đơn 0 ₫ hoặc số âm không cộng điểm', () => {
      expect(LoyaltyEngine.earn(0)).toBe(0);
      expect(LoyaltyEngine.earn(-50_000)).toBe(0);
    });
  });

  describe('hạng theo tổng chi tiêu', () => {
    it('đúng mốc Bạc 5 triệu, Vàng 15 triệu, Kim cương 30 triệu', () => {
      expect(LoyaltyEngine.tier(0).tier).toBe('MEMBER');
      expect(LoyaltyEngine.tier(4_999_999).tier).toBe('MEMBER');
      expect(LoyaltyEngine.tier(5_000_000).tier).toBe('SILVER');
      expect(LoyaltyEngine.tier(14_999_999).tier).toBe('SILVER');
      expect(LoyaltyEngine.tier(15_000_000).tier).toBe('GOLD');
      expect(LoyaltyEngine.tier(30_000_000).tier).toBe('DIAMOND');
    });

    it('hạng cao nhất không có hạng kế tiếp; còn lại báo số tiền còn thiếu', () => {
      expect(LoyaltyEngine.nextTier(30_000_000)).toBeNull();
      expect(LoyaltyEngine.nextTier(0)).toMatchObject({ tier: { tier: 'SILVER' }, missing: 5_000_000 });
      expect(LoyaltyEngine.nextTier(12_000_000)).toMatchObject({ tier: { tier: 'GOLD' }, missing: 3_000_000 });
    });

    it('mốc hạng giảm dần để so sánh nhanh', () => {
      const minSpends = LOYALTY_TIERS.map((t) => t.minSpend);
      expect(minSpends).toEqual([...minSpends].sort((a, b) => b - a));
    });
  });

  describe('đổi điểm lấy giảm giá', () => {
    it('1 điểm = 1.000 ₫, trừ thẳng vào hóa đơn', () => {
      expect(LoyaltyEngine.planRedeem(30, 100, 500_000)).toEqual({ points: 30, discount: 30_000 });
    });

    it('không cho đổi quá số điểm đang có', () => {
      expect(() => LoyaltyEngine.planRedeem(101, 100, 500_000)).toThrow(/chỉ còn 100 điểm/);
    });

    it('không cho giảm quá giá trị hóa đơn', () => {
      expect(() => LoyaltyEngine.planRedeem(50, 100, 20_000)).toThrow(/dùng tối đa 20 điểm/);
      expect(LoyaltyEngine.planRedeem(20, 100, 20_000)).toEqual({ points: 20, discount: 20_000 });
    });

    it('số điểm 0, âm hoặc số lẻ bị từ chối', () => {
      for (const p of [0, -5, 2.5]) expect(() => LoyaltyEngine.planRedeem(p, 100, 500_000)).toThrow(BusinessRuleError);
    });

    it('hóa đơn 0 ₫ thì không đổi được điểm', () => {
      expect(() => LoyaltyEngine.planRedeem(1, 100, 0)).toThrow(/không còn gì để giảm/);
    });
  });
});
