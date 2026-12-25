// Replays all previously failing formal-verification cases against the HARDENED salon-app code in apps/api/dist/.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const { PromotionEngine } = require('../apps/api/dist/billing/promotion.engine.js');
const { CommissionCalculator } = require('../apps/api/dist/billing/commission.calculator.js');
const { LoyaltyEngine } = require('../apps/api/dist/loyalty/loyalty.engine.js');
const { PromotionType, AssignmentRole, CommissionMode } = require('../apps/api/dist/common/enums.js');

const assert = (cond, msg) => { if (!cond) { console.error('[FAIL]', msg); process.exit(1); } };

console.log('=== LIVE REPLAY AGAINST HARDENED salon-app CODE (apps/api/dist) ===\n');

// 1. PromotionEngine.best (FIXED): base == 0 -> safe 0 discount, never NaN
const fixedZeroRes = PromotionEngine.best(
  { isMember: true, firstVisitPromoUsed: false },
  [{ id: 1, name: 'Giam 1đ', type: PromotionType.AMOUNT, value: 1, memberOnly: false, firstVisitOnly: false, serviceCategory: null, isValidOn: () => true }],
  [{ key: 0, category: 'CAT', amount: 0 }, { key: 1, category: 'CAT', amount: 0 }],
  '2026-12-24',
);
assert(fixedZeroRes.total === 0 && !Number.isNaN(fixedZeroRes.total), 'FIXED base==0 must return 0');
console.log('[PASS] PromotionEngine FIXED base==0 -> 0 (no NaN)');

// 2. PromotionEngine.best (FIXED 4-line overflow repro): [10000,10000,10000,1], value=30000
const overflowRes = PromotionEngine.best(
  { isMember: true, firstVisitPromoUsed: false },
  [{ id: 2, name: 'Giam 30k', type: PromotionType.AMOUNT, value: 30000, memberOnly: false, firstVisitOnly: false, serviceCategory: null, isValidOn: () => true }],
  [{ key: 0, category: 'CAT', amount: 10000 }, { key: 1, category: 'CAT', amount: 10000 }, { key: 2, category: 'CAT', amount: 10000 }, { key: 3, category: 'CAT', amount: 1 }],
  '2026-12-24',
);
assert(overflowRes.total === 30000, `Expected total=30000, got ${overflowRes.total}`);
assert(overflowRes.discounts.get(3) <= 1, `Line 3 discount ${overflowRes.discounts.get(3)} exceeds line amount 1!`);
console.log('[PASS] PromotionEngine FIXED [10k,10k,10k,1] cap=30k ->', Object.fromEntries(overflowRes.discounts.entries()));

// 3. CommissionCalculator rejects negative shareOverride & duplicate employeeId
let threwNeg = false;
try {
  CommissionCalculator.compute(
    { serviceName: 'Cat toc', price: 1_000_000, rate: 0.1, mode: CommissionMode.PERCENT_SPLIT, leadShare: 0.7, assistantFixedFee: 0 },
    [{ employeeId: 1, role: AssignmentRole.LEAD_STYLIST, shareOverride: 2 }, { employeeId: 2, role: AssignmentRole.ASSISTANT, shareOverride: -1 }],
  );
} catch { threwNeg = true; }
assert(threwNeg, 'CommissionCalculator must reject negative/out-of-range shareOverride');
console.log('[PASS] CommissionCalculator rejects shareOverride=[2, -1]');

let threwDup = false;
try {
  CommissionCalculator.compute(
    { serviceName: 'Cat toc', price: 500_000, rate: 0.1, mode: CommissionMode.PERCENT_SPLIT, leadShare: 0.7, assistantFixedFee: 0 },
    [{ employeeId: 1, role: AssignmentRole.LEAD_STYLIST, shareOverride: 0.5, personalRate: 0.2 }, { employeeId: 1, role: AssignmentRole.LEAD_STYLIST, shareOverride: 0.5, personalRate: 0.2 }],
  );
} catch { threwDup = true; }
assert(threwDup, 'CommissionCalculator must reject duplicate employeeId');
console.log('[PASS] CommissionCalculator rejects duplicate employeeId');

// 4. LoyaltyEngine.applyLedgerDelta exact conservation on cancel(inv1) + cancel(inv2)
const e1 = LoyaltyEngine.earn(10_000);
let s = { points: 0, debt: 0 };
s = LoyaltyEngine.applyLedgerDelta(s.points, s.debt, e1);       // pay inv1: (1, 0)
const plan = LoyaltyEngine.planRedeem(1, s.points, 10_000);
s = LoyaltyEngine.applyLedgerDelta(s.points, s.debt, -plan.points); // redeem inv2: (0, 0)
s = LoyaltyEngine.applyLedgerDelta(s.points, s.debt, -e1);      // cancel inv1: (0, 1)
s = LoyaltyEngine.applyLedgerDelta(s.points, s.debt, plan.points);  // cancel inv2: (0, 0)
assert(s.points === 0 && s.debt === 0, `Expected (0, 0), got ${JSON.stringify(s)}`);
console.log('[PASS] LoyaltyEngine.applyLedgerDelta cancel(inv1)+cancel(inv2) -> exact (0 pts, 0 debt)');
