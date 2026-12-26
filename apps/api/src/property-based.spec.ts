import fc from 'fast-check';
import { AssignmentRole, CommissionMode, PromotionType } from './common/enums';
import { Money } from './common/value-objects';
import { overlaps } from './common/time';
import { applyTransfer } from './inventory/transfer';
import { LoyaltyEngine } from './loyalty/loyalty.engine';
import { PromotionEngine, type PromoDefinition } from './billing/promotion.engine';
import { CommissionCalculator } from './billing/commission.calculator';

/**
 * Property-based & stateful model-checking tests powered by `fast-check`.
 * Automatically shrinks any counterexample down to the minimal failing input/sequence.
 */
describe('Property-based & stateful verification (fast-check)', () => {
  it('LoyaltyEngine.applyLedgerDelta conserves (points - debt) across arbitrary earn/clawback/refund command sequences', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: -5000, max: 5000 }), { minLength: 1, maxLength: 60 }),
        (deltas) => {
          let points = 0;
          let debt = 0;
          let modelNet = 0;
          for (const d of deltas) {
            const next = LoyaltyEngine.applyLedgerDelta(points, debt, d);
            points = next.points;
            debt = next.debt;
            modelNet += d;
            expect(points).toBeGreaterThanOrEqual(0);
            expect(debt).toBeGreaterThanOrEqual(0);
            // Exclusivity: never both positive at the same time
            expect(points === 0 || debt === 0).toBe(true);
            // Exact conservation against theoretical signed ledger model
            expect(points - debt).toBe(modelNet);
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it('LoyaltyEngine.planRedeem preserves non-negative points & invoice total', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1000 }),
        fc.integer({ min: 0, max: 1000 }),
        fc.integer({ min: 0, max: 5_000_000 }),
        (requested, available, invoiceTotal) => {
          const canRedeem = requested <= available && invoiceTotal > 0 && requested * 1000 <= invoiceTotal;
          if (canRedeem) {
            const res = LoyaltyEngine.planRedeem(requested, available, invoiceTotal);
            expect(res.points).toBe(requested);
            expect(res.discount).toBe(requested * 1000);
            expect(available - res.points).toBeGreaterThanOrEqual(0);
            expect(invoiceTotal - res.discount).toBeGreaterThanOrEqual(0);
          } else {
            expect(() => LoyaltyEngine.planRedeem(requested, available, invoiceTotal)).toThrow();
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it('LoyaltyEngine.tier is monotonic and nextTier.missing is strictly positive when non-DIAMOND', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000_000 }),
        fc.integer({ min: 0, max: 100_000_000 }),
        (a, b) => {
          const rank: Record<string, number> = { MEMBER: 0, SILVER: 1, GOLD: 2, DIAMOND: 3 };
          const lo = Math.min(a, b);
          const hi = Math.max(a, b);
          expect(rank[LoyaltyEngine.tier(hi).tier]).toBeGreaterThanOrEqual(rank[LoyaltyEngine.tier(lo).tier]);

          const nt = LoyaltyEngine.nextTier(lo);
          if (LoyaltyEngine.tier(lo).tier === 'DIAMOND') {
            expect(nt).toBeNull();
          } else {
            expect(nt).not.toBeNull();
            expect(nt!.missing).toBeGreaterThan(0);
            expect(lo + nt!.missing).toBe(nt!.tier.minSpend);
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it('applyTransfer conserves global stock across arbitrary valid/invalid transfer sequences', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 500 }),
        fc.integer({ min: 0, max: 500 }),
        fc.array(fc.record({ dir: fc.boolean(), qty: fc.integer({ min: -5, max: 150 }) }), { minLength: 1, maxLength: 40 }),
        (initA, initB, ops) => {
          const a = { stock: initA };
          const b = { stock: initB };
          const total = initA + initB;
          for (const op of ops) {
            const src = op.dir ? a : b;
            const dst = op.dir ? b : a;
            if (op.qty > 0 && src.stock >= op.qty) {
              applyTransfer(src, dst, op.qty);
            } else {
              expect(() => applyTransfer(src, dst, op.qty)).toThrow();
            }
            expect(a.stock).toBeGreaterThanOrEqual(0);
            expect(b.stock).toBeGreaterThanOrEqual(0);
            expect(a.stock + b.stock).toBe(total);
          }
        },
      ),
      { numRuns: 250 },
    );
  });

  it('PromotionEngine.best (AMOUNT & PERCENT) never exceeds line amounts, never produces NaN, and conserves cap', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 2_000_000 }), { minLength: 1, maxLength: 8 }),
        fc.constantFrom(PromotionType.AMOUNT, PromotionType.PERCENT),
        fc.integer({ min: -10, max: 5_000_000 }),
        (amounts, type, rawValue) => {
          const value = type === PromotionType.PERCENT ? Math.min(rawValue, 100) : rawValue;
          const promo: PromoDefinition = {
            id: 1,
            name: 'FC Promo',
            type,
            value,
            memberOnly: false,
            firstVisitOnly: false,
            serviceCategory: null,
            isValidOn: () => true,
          };
          const lines = amounts.map((amount, key) => ({ key, category: 'CAT', amount }));
          const res = PromotionEngine.best({ isMember: true, firstVisitPromoUsed: false }, [promo], lines, '2026-12-26');
          expect(Number.isFinite(res.total)).toBe(true);
          expect(res.total).toBeGreaterThanOrEqual(0);
          let sum = 0;
          for (const [key, d] of res.discounts.entries()) {
            expect(Number.isFinite(d)).toBe(true);
            expect(d).toBeGreaterThanOrEqual(0);
            expect(d).toBeLessThanOrEqual(amounts[key]);
            sum += d;
          }
          expect(sum).toBe(res.total);
          const totalAmount = amounts.reduce((s, x) => s + x, 0);
          expect(res.total).toBeLessThanOrEqual(totalAmount);
          if (type === PromotionType.AMOUNT && value > 0 && res.promotion) {
            expect(res.total).toBe(Math.min(value, totalAmount));
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it('CommissionCalculator (PERCENT_SPLIT) produces non-negative payouts conserving the exact pool', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10_000_000 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 1, max: 3 }),
        fc.integer({ min: 0, max: 3 }),
        (price, ratePct, leadSharePct, numLeads, numAssts) => {
          const rate = ratePct / 100;
          const leadShare = numAssts > 0 ? leadSharePct / 100 : 1;
          const people = [
            ...Array.from({ length: numLeads }, (_, i) => ({ employeeId: i + 1, role: AssignmentRole.LEAD_STYLIST })),
            ...Array.from({ length: numAssts }, (_, i) => ({ employeeId: 100 + i, role: AssignmentRole.ASSISTANT })),
          ];
          const results = CommissionCalculator.compute(
            { serviceName: 'FC', price, rate, mode: CommissionMode.PERCENT_SPLIT, leadShare, assistantFixedFee: 0 },
            people,
          );
          const pool = Math.round(price * rate);
          const sum = results.reduce((s, r) => s + r.amount, 0);
          for (const r of results) expect(r.amount).toBeGreaterThanOrEqual(0);
          expect(sum).toBe(pool);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('Money value object & time.overlaps satisfy algebraic laws', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -1_000_000, max: 1_000_000 }),
        fc.integer({ min: -1_000_000, max: 1_000_000 }),
        (a, b) => {
          // Commutativity and roundtrip
          expect(Money.of(a).add(Money.of(b)).equals(Money.of(b).add(Money.of(a)))).toBe(true);
          expect(Money.of(a).add(Money.of(b)).subtract(Money.of(b)).toNumber()).toBe(a);

          // Half-open interval symmetry & touching disjointness
          const start1 = Math.min(Math.abs(a), 10000);
          const end1 = start1 + Math.max(1, Math.abs(b) % 100);
          const t1 = new Date(start1 * 60_000);
          const t2 = new Date(end1 * 60_000);
          const t3 = new Date((end1 + 30) * 60_000);
          expect(overlaps(t1, t2, t2, t3)).toBe(false);
          expect(overlaps(t2, t3, t1, t2)).toBe(false);
          expect(overlaps(t1, t2, t1, t2)).toBe(true);
        },
      ),
      { numRuns: 300 },
    );
  });
});
