import { BranchScopeSpec, DEFAULT_PROMOTION_SPEC } from '../billing/promotion.strategies';
import { PromotionEngine } from '../billing/promotion.engine';
import { PromotionType } from '../common/enums';
import { effectiveServicePrice } from '../catalog/branch-service-override.entity';
import { resolveEffectiveBranchId } from '../employees/employee-branch-rotation.entity';

describe('Multi-branch flexibility (Step C)', () => {
  describe('Branch-scoped promotions', () => {
    const makePromo = (id: number, value: number, branchId: number | null) => ({
      id,
      name: `Promo ${id}`,
      type: PromotionType.AMOUNT,
      value,
      memberOnly: false,
      firstVisitOnly: false,
      serviceCategory: null,
      branch: branchId ? { id: branchId } : null,
      isValidOn: () => true,
    });

    it('BranchScopeSpec matches global promos and same-branch promos only', () => {
      const spec = new BranchScopeSpec();
      expect(spec.isSatisfiedBy({ promo: makePromo(1, 50_000, null), customer: null, date: '2026-12-27', branchId: 2 })).toBe(true);
      expect(spec.isSatisfiedBy({ promo: makePromo(2, 50_000, 1), customer: null, date: '2026-12-27', branchId: 1 })).toBe(true);
      expect(spec.isSatisfiedBy({ promo: makePromo(2, 50_000, 1), customer: null, date: '2026-12-27', branchId: 2 })).toBe(false);
    });

    it('PromotionEngine picks best eligible promo for the invoice branch', () => {
      const promos = [makePromo(1, 100_000, 1), makePromo(2, 40_000, null)];
      const lines = [{ key: 0, category: 'CẮT', amount: 300_000 }];
      expect(PromotionEngine.best(null, promos, lines, '2026-12-27', DEFAULT_PROMOTION_SPEC, undefined, 1).promotion?.id).toBe(1);
      expect(PromotionEngine.best(null, promos, lines, '2026-12-27', DEFAULT_PROMOTION_SPEC, undefined, 2).promotion?.id).toBe(2);
    });
  });

  describe('Branch service price overrides', () => {
    it('falls back to basePrice when no override exists', () => {
      expect(effectiveServicePrice(250_000, null)).toBe(250_000);
      expect(effectiveServicePrice(250_000, { price: null })).toBe(250_000);
    });

    it('uses override price when configured for a branch', () => {
      expect(effectiveServicePrice(250_000, { price: 320_000 })).toBe(320_000);
      expect(effectiveServicePrice(250_000, { price: 0 })).toBe(0);
    });
  });

  describe('Cross-branch rotating stylists', () => {
    it('returns rotated branch on matching weekday and home branch otherwise', () => {
      const rotations = [
        { weekday: 4, branchId: 2 },
        { weekday: 5, branchId: 2 },
      ];
      expect(resolveEffectiveBranchId(1, 1, rotations)).toBe(1); // Monday -> home CN1
      expect(resolveEffectiveBranchId(1, 4, rotations)).toBe(2); // Thursday -> rotated CN2
      expect(resolveEffectiveBranchId(1, 5, rotations)).toBe(2); // Friday -> rotated CN2
      expect(resolveEffectiveBranchId(1, 0, rotations)).toBe(1); // Sunday -> home CN1
    });
  });
});
