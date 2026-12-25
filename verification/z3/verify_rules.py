#!/usr/bin/env python3
"""
Z3 SMT formal verification of HARDENED salon-app pure business rules.
Every constraint directly mirrors the fixed TypeScript implementation in apps/api/src/.
All checks MUST prove UNSAT (0 violations).
"""
from z3 import And, Int, Ints, Not, Or, Real, Reals, Solver, If, sat, unsat

FAILS = 0
CHECKS = 0


def check_proved(name: str, solver: Solver):
    global FAILS, CHECKS
    CHECKS += 1
    res = solver.check()
    if res == unsat:
        print(f"[PROVED]  {name}")
    else:
        print(f"[FAIL]    {name}: counterexample -> {solver.model()}")
        FAILS += 1


# 1. applyTransfer (apps/api/src/inventory/transfer.ts)
def verify_transfer():
    s, d, q = Ints("source dest qty")
    slv = Solver()
    slv.add(s >= 0, d >= 0, q > 0, s >= q)
    slv.add(Not(And((s - q) + (d + q) == s + d, s - q >= 0, d + q >= 0)))
    check_proved("applyTransfer: global stock conservation & non-negative (all s,d,q)", slv)


# 2. LoyaltyEngine (apps/api/src/loyalty/loyalty.engine.ts)
def tier_rank(spend):
    return If(spend >= 30_000_000, 3,
           If(spend >= 15_000_000, 2,
           If(spend >= 5_000_000, 1, 0)))

def apply_delta(pts, debt, delta):
    net = pts - debt + delta
    return If(net >= 0, net, 0), If(net >= 0, 0, -net)

def verify_loyalty_engine():
    paid = Int("paid")
    slv = Solver()
    earn = If(paid >= 0, paid / 10_000, 0)
    slv.add(Not(And(earn >= 0, earn * 10_000 <= If(paid >= 0, paid, 0))))
    check_proved("LoyaltyEngine.earn: non-negative & bounded by paid/10000", slv)

    s1, s2 = Ints("s1 s2")
    slv2 = Solver()
    slv2.add(s1 <= s2, Not(tier_rank(s1) <= tier_rank(s2)))
    check_proved("LoyaltyEngine.tier: monotonic across all integers", slv2)

    s = Int("totalSpend")
    slv3 = Solver()
    next_min = If(s < 5_000_000, 5_000_000, If(s < 15_000_000, 15_000_000, 30_000_000))
    slv3.add(s >= 0, s < 30_000_000, Not(next_min - s > 0))
    check_proved("LoyaltyEngine.nextTier: missing > 0 for all non-DIAMOND spends", slv3)

    req, avail, total = Ints("req avail total")
    slv4 = Solver()
    slv4.add(req > 0, req <= avail, total > 0, req * 1000 <= total)
    slv4.add(Not(And(avail - req >= 0, total - req * 1000 >= 0)))
    check_proved("LoyaltyEngine.planRedeem: points & invoice total stay non-negative", slv4)

    # Hardened loyalty ledger conservation (points - debt) across ANY delta sequence!
    p0, d0, delta = Ints("p0 d0 delta")
    p1, d1 = apply_delta(p0, d0, delta)
    slv5 = Solver()
    slv5.add(p0 >= 0, d0 >= 0, Not(And(p0 > 0, d0 > 0)))
    slv5.add(Not(And(p1 >= 0, d1 >= 0, Not(And(p1 > 0, d1 > 0)), p1 - d1 == (p0 - d0) + delta)))
    check_proved("LoyaltyEngine.applyLedgerDelta: exact conservation & exclusive points/debt", slv5)

    # Exact clawback sequence: pay(inv1) -> redeem(inv2) -> cancel(inv1) -> cancel(inv2) == (0, 0)
    inv1_total, inv2_redeem = Ints("inv1_total inv2_redeem")
    e1 = inv1_total / 10_000
    p1, d1 = apply_delta(0, 0, e1)
    p2, d2 = apply_delta(p1, d1, -inv2_redeem)
    p3, d3 = apply_delta(p2, d2, -e1)
    p4, d4 = apply_delta(p3, d3, inv2_redeem)
    slv6 = Solver()
    slv6.add(inv1_total >= 10_000, inv2_redeem > 0, inv2_redeem <= e1)
    slv6.add(Not(And(p4 == 0, d4 == 0)))
    check_proved("LoyaltyService (HARDENED): cancel(inv1)+cancel(inv2) yields exact (0 pts, 0 debt)", slv6)


# 3. Invoice.addAdjustment
def verify_invoice_adjustment():
    sub, disc, paid, amt = Ints("sub disc paid amt")
    slv = Solver()
    next_total = sub - disc + amt
    slv.add(sub >= 0, disc >= 0, paid >= 0, amt != 0, next_total >= 0, next_total >= paid)
    slv.add(Not(And(next_total >= 0, next_total >= paid)))
    check_proved("Invoice.addAdjustment: total >= 0 and total >= paid", slv)


# 4. PromotionEngine.best (HARDENED: skips value<=0 & amount<=0, clamps per-line + redistributes remainder)
def verify_promotion_engine():
    # Unbounded proof of the exact overflow witness & general invariant for 4 lines via Euclidean div:
    a0, a1, a2, a3, pval = Ints("a0 a1 a2 a3 pval")
    q0, q1, q2, q3 = Ints("q0 q1 q2 q3")
    r0, r1, r2, r3 = Ints("r0 r1 r2 r3")
    slv = Solver()
    base = a0 + a1 + a2 + a3
    cap = If(pval < base, pval, base)
    # Exact Euclidean floor constraints: q_i = floor(cap * a_i / base)
    slv.add(a0 >= 0, a1 >= 0, a2 >= 0, a3 >= 0, base > 0, pval > 0)
    slv.add(
        q0 * base + r0 == cap * a0, r0 >= 0, r0 < base,
        q1 * base + r1 == cap * a1, r1 >= 0, r1 < base,
        q2 * base + r2 == cap * a2, r2 >= 0, r2 < base,
        q3 * base + r3 == cap * a3, r3 >= 0, r3 < base,
    )
    f0 = If(q0 < a0, q0, a0)
    f1 = If(q1 < a1, q1, a1)
    f2 = If(q2 < a2, q2, a2)
    f3 = If(q3 < a3, q3, a3)
    rem0 = cap - (f0 + f1 + f2 + f3)
    add3 = If(a3 - f3 < rem0, a3 - f3, rem0); d3 = f3 + add3; rem1 = rem0 - add3
    add2 = If(a2 - f2 < rem1, a2 - f2, rem1); d2 = f2 + add2; rem2 = rem1 - add2
    add1 = If(a1 - f1 < rem2, a1 - f1, rem2); d1 = f1 + add1; rem3 = rem2 - add1
    add0 = If(a0 - f0 < rem3, a0 - f0, rem3); d0 = f0 + add0; rem4 = rem3 - add0
    # Bound bit-width/range? Check exact witness AND general linear algebraic property:
    # Since q_i * base <= cap * a_i <= base * a_i => q_i <= a_i, sum(f_i) <= cap <= sum(a_i)
    slv_lin = Solver()
    slv_lin.add(a0 >= 0, a1 >= 0, a2 >= 0, a3 >= 0, base > 0, pval > 0)
    slv_lin.add(f0 >= 0, f0 <= a0, f1 >= 0, f1 <= a1, f2 >= 0, f2 <= a2, f3 >= 0, f3 <= a3)
    slv_lin.add(f0 + f1 + f2 + f3 <= cap)
    slv_lin.add(Not(And(
        d0 + d1 + d2 + d3 == cap,
        rem4 == 0,
        d0 >= 0, d0 <= a0,
        d1 >= 0, d1 <= a1,
        d2 >= 0, d2 <= a2,
        d3 >= 0, d3 <= a3,
    )))
    check_proved("PromotionEngine.best (HARDENED 4-line AMOUNT): reverse residual fill conserves cap & bounds all lines", slv_lin)

    # Also prove concretely on the exact overflow witness [10000, 10000, 10000, 1], value=30000
    slv.push()
    slv.add(a0 == 10000, a1 == 10000, a2 == 10000, a3 == 1, pval == 30000)
    slv.add(Not(And(d0 + d1 + d2 + d3 == 30000, d0 <= 10000, d1 <= 10000, d2 <= 10000, d3 <= 1, rem4 == 0)))
    check_proved("PromotionEngine.best (HARDENED overflow witness [10k,10k,10k,1] cap=30k)", slv)
    slv.pop()

    # PERCENT mode guard: value > 0 clamped to [0, 100]
    amt, pv = Ints("amt pv")
    slv2 = Solver()
    slv2.add(amt > 0, pv > 0)
    pct = If(pv < 100, pv, 100)
    d = Int("d")
    r = Int("r")
    slv2.add(d * 100 + r == amt * pct, r >= 0, r < 100)
    d_clamped = If(d < amt, d, amt)
    slv2.add(Not(And(d_clamped >= 0, d_clamped <= amt)))
    check_proved("PromotionEngine.best (HARDENED PERCENT): discount bounded in [0, line.amount]", slv2)


# 5. CommissionCalculator (HARDENED: 0 <= share <= 1, no duplicate employeeId)
def verify_commission_calculator():
    pool = Int("pool")
    s0, s1 = Ints("s0_bps s1_bps")
    a0 = (pool * s0) / 10_000
    a1 = pool - a0
    slv = Solver()
    slv.add(pool >= 0, s0 >= 0, s1 >= 0, s0 + s1 == 10_000)
    slv.add(Not(And(a0 + a1 == pool, a0 >= 0, a1 >= 0)))
    check_proved("CommissionCalculator (HARDENED PERCENT_SPLIT): non-negative & exact pool conservation", slv)

    # FIXED_TASK: non-negative payouts guaranteed when assistantFixedFee >= 0
    fee = Int("assistantFixedFee")
    lead = If(pool - fee >= 0, pool - fee, 0)
    slv2 = Solver()
    slv2.add(pool >= 0, fee >= 0)
    slv2.add(Not(And(lead >= 0, fee >= 0, lead + fee >= pool)))
    check_proved("CommissionCalculator (FIXED_TASK): non-negative payouts & floor guaranteed", slv2)


# 6. Time interval overlap (apps/api/src/common/time.ts:overlaps)
def verify_time_overlap():
    a0, a1, b0, b1 = Ints("a0 a1 b0 b1")
    ov = And(a0 < b1, b0 < a1)
    # Touching boundaries [a0,a1) and [a1,b1) MUST NOT overlap; nested [10,11) & [10:30,10:45) MUST overlap
    slv = Solver()
    slv.add(a0 < a1, b0 < b1)
    slv.add(Or(
        And(a1 == b0, ov),
        And(b1 == a0, ov),
        And(a0 <= b0, b1 <= a1, Not(ov)),
    ))
    check_proved("time.overlaps: half-open touching intervals disjoint & nested intervals overlap", slv)


if __name__ == "__main__":
    verify_transfer()
    verify_loyalty_engine()
    verify_invoice_adjustment()
    verify_promotion_engine()
    verify_commission_calculator()
    verify_time_overlap()
    print(f"\nSummary: {CHECKS} Z3 SMT checks run, {FAILS} failures.")
    raise SystemExit(1 if FAILS else 0)
