// HARDENED TLA-ts model of LoyaltyService using LoyaltyEngine.applyLedgerDelta (points - debt conservation).
// Matches apps/api/src/loyalty/loyalty.module.ts & loyalty.engine.ts.

let inv1 = "none"; // "none" | "paid" | "cancelled"
let inv2 = "none"; // "none" | "draft" | "cancelled"
let inv1Earned = 0;
let inv2Redeemed = 0;
let customerPoints = 0;
let customerDebt = 0;
let expectedNet = 0;

export const payInv1 = () => {
  if (inv1 !== "none") return;
  inv1 = "paid";
  inv1Earned = 10;
  const net = customerPoints - customerDebt + 10;
  customerPoints = net >= 0 ? net : 0;
  customerDebt = net >= 0 ? 0 : -net;
  expectedNet += 10;
};

export const createInv2AndRedeem = () => {
  if (inv2 !== "none") return;
  if (customerPoints < 10) return;
  inv2 = "draft";
  inv2Redeemed = 10;
  const net = customerPoints - customerDebt - 10;
  customerPoints = net >= 0 ? net : 0;
  customerDebt = net >= 0 ? 0 : -net;
  expectedNet -= 10;
};

export const cancelInv1 = () => {
  if (inv1 !== "paid") return;
  inv1 = "cancelled";
  const net = customerPoints - customerDebt - inv1Earned;
  customerPoints = net >= 0 ? net : 0;
  customerDebt = net >= 0 ? 0 : -net;
  expectedNet -= inv1Earned;
  inv1Earned = 0;
};

export const cancelInv2 = () => {
  if (inv2 !== "draft") return;
  inv2 = "cancelled";
  const net = customerPoints - customerDebt + inv2Redeemed;
  customerPoints = net >= 0 ? net : 0;
  customerDebt = net >= 0 ? 0 : -net;
  expectedNet += inv2Redeemed;
  inv2Redeemed = 0;
};

export const pointsAndDebtNonNegative = () => customerPoints >= 0 && customerDebt >= 0;
export const exclusivePointsOrDebt = () => !(customerPoints > 0 && customerDebt > 0);
export const pointsConserved = () => customerPoints - customerDebt === expectedNet;
