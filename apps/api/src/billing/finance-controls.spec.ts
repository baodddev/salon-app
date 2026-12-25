import { prorateMonthlySalary, requiresDiscountApproval, weightedAverageCost } from './accounting-helpers';

describe('Finance controls & accounting helpers (Step B)', () => {
  describe('weightedAverageCost', () => {
    it('uses new unitCost when old stock is empty', () => {
      expect(weightedAverageCost(0, 0, 10, 120_000)).toBe(120_000);
    });

    it('computes weighted average across existing stock and new receipt', () => {
      // 10 @ 100k + 10 @ 140k = 120k avg
      expect(weightedAverageCost(10, 100_000, 10, 140_000)).toBe(120_000);
      // 4 @ 80k + 6 @ 100k = (320k + 600k)/10 = 92k
      expect(weightedAverageCost(4, 80_000, 6, 100_000)).toBe(92_000);
    });
  });

  describe('prorateMonthlySalary', () => {
    it('matches full monthly salary for Feb (28 days), leap Feb (29 days), and March (31 days)', () => {
      expect(prorateMonthlySalary(15_000_000, '2026-02-01', '2026-02-28')).toBe(15_000_000);
      expect(prorateMonthlySalary(15_000_000, '2024-02-01', '2024-02-29')).toBe(15_000_000);
      expect(prorateMonthlySalary(15_000_000, '2026-03-01', '2026-03-31')).toBe(15_000_000);
    });

    it('prorates partial and cross-month ranges accurately by each month length', () => {
      // 1 day in Feb 2026 (28) + 1 day in Mar 2026 (31)
      const expected = Math.round(28_000_000 / 28 + 28_000_000 / 31);
      expect(prorateMonthlySalary(28_000_000, '2026-02-28', '2026-03-01')).toBe(expected);
    });
  });

  describe('requiresDiscountApproval (maker-checker)', () => {
    it('allows small discounts below both VND and percent thresholds', () => {
      expect(requiresDiscountApproval(50_000, 1_000_000, 200_000, 0.2)).toBe(false);
    });

    it('triggers approval when exceeding VND threshold', () => {
      expect(requiresDiscountApproval(200_000, 2_000_000, 200_000, 0.2)).toBe(true);
    });

    it('triggers approval when exceeding percentage threshold even for small bills', () => {
      expect(requiresDiscountApproval(80_000, 300_000, 200_000, 0.2)).toBe(true);
    });
  });
});
