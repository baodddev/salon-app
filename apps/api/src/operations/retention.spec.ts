import { LoyaltyEngine } from '../loyalty/loyalty.engine';
import { pickBestWaitlistMatch } from './retention.service';

describe('Retention, annual loyalty decay & waitlist (Step D)', () => {
  describe('LoyaltyEngine.evaluateAnnualLoyalty', () => {
    const now = new Date('2026-12-26T00:00:00Z');

    it('expires points past pointsExpireAt and downgrades tier using annualSpend', () => {
      const res = LoyaltyEngine.evaluateAnnualLoyalty(
        {
          loyaltyPoints: 120,
          totalSpend: 40_000_000, // historical Diamond
          annualSpend: 6_000_000, // current year only Silver
          pointsExpireAt: new Date('2026-12-01T00:00:00Z'),
        },
        now,
      );
      expect(res.expiredPoints).toBe(120);
      expect(res.nextTier.tier).toBe('SILVER');
      expect(res.resetAnnualSpend).toBe(true);
    });

    it('keeps active points when not yet expired', () => {
      const res = LoyaltyEngine.evaluateAnnualLoyalty(
        {
          loyaltyPoints: 80,
          totalSpend: 20_000_000,
          annualSpend: 20_000_000,
          pointsExpireAt: new Date('2027-06-01T00:00:00Z'),
        },
        now,
      );
      expect(res.expiredPoints).toBe(0);
      expect(res.nextTier.tier).toBe('GOLD');
    });
  });

  describe('pickBestWaitlistMatch', () => {
    it('prioritizes matching service, then matching stylist, then earliest signup', () => {
      const entries = [
        { id: 1, serviceIds: [9], stylistId: null, createdAt: new Date('2026-12-25T08:00:00Z') },
        { id: 2, serviceIds: [2], stylistId: 5, createdAt: new Date('2026-12-25T09:00:00Z') },
        { id: 3, serviceIds: [2], stylistId: 3, createdAt: new Date('2026-12-25T10:00:00Z') },
      ];
      expect(pickBestWaitlistMatch(entries, [2], 3)).toBe(3);
      expect(pickBestWaitlistMatch(entries, [2], 99)).toBe(2);
      expect(pickBestWaitlistMatch([], [2], 3)).toBeNull();
    });
  });
});
