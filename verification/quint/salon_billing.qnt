// HARDENED Quint formal state-machine spec of salon-app Billing + Prepaid + Loyalty (with loyaltyDebt ledger).
// Mirrors apps/api/src/billing/{billing.service.ts, prepaid.service.ts} & loyalty/loyalty.module.ts.

module salon_billing {
  type InvStatus = None | Draft | Pending | Paid | Cancelled

  var inv1Status: InvStatus
  var inv1Paid: int
  var inv1Total: int
  var inv1UsedPkg: bool
  var inv1UsedVoucher: bool
  var inv1PtsRedeemed: int
  var inv1PtsEarned: int

  var inv2Status: InvStatus
  var inv2PtsRedeemed: int

  var pkgRemaining: int
  var pkgTotal: int
  var voucherHolder: int // 0 = free, 1 = inv1
  var customerPts: int
  var customerDebt: int
  var totalEarnedNet: int

  pure def applyDelta(pts: int, debt: int, delta: int): { p: int, d: int } = {
    val net = pts - debt + delta
    if (net >= 0) { p: net, d: 0 } else { p: 0, d: -net }
  }

  action init = all {
    inv1Status' = None,
    inv1Paid' = 0,
    inv1Total' = 0,
    inv1UsedPkg' = false,
    inv1UsedVoucher' = false,
    inv1PtsRedeemed' = 0,
    inv1PtsEarned' = 0,
    inv2Status' = None,
    inv2PtsRedeemed' = 0,
    pkgTotal' = 2,
    pkgRemaining' = 2,
    voucherHolder' = 0,
    customerPts' = 0,
    customerDebt' = 0,
    totalEarnedNet' = 0,
  }

  action createInv1 = all {
    inv1Status == None,
    inv1Status' = Draft,
    inv1Total' = 100,
    inv1Paid' = 0,
    inv1UsedPkg' = false,
    inv1UsedVoucher' = false,
    inv1PtsRedeemed' = 0,
    inv1PtsEarned' = 0,
    inv2Status' = inv2Status, inv2PtsRedeemed' = inv2PtsRedeemed,
    pkgRemaining' = pkgRemaining, pkgTotal' = pkgTotal,
    voucherHolder' = voucherHolder,
    customerPts' = customerPts, customerDebt' = customerDebt, totalEarnedNet' = totalEarnedNet,
  }

  action createInv2 = all {
    inv2Status == None,
    inv2Status' = Draft,
    inv2PtsRedeemed' = 0,
    inv1Status' = inv1Status, inv1Paid' = inv1Paid, inv1Total' = inv1Total,
    inv1UsedPkg' = inv1UsedPkg, inv1UsedVoucher' = inv1UsedVoucher,
    inv1PtsRedeemed' = inv1PtsRedeemed, inv1PtsEarned' = inv1PtsEarned,
    pkgRemaining' = pkgRemaining, pkgTotal' = pkgTotal,
    voucherHolder' = voucherHolder,
    customerPts' = customerPts, customerDebt' = customerDebt, totalEarnedNet' = totalEarnedNet,
  }

  action applyPackageInv1 = all {
    inv1Status == Draft,
    not(inv1UsedPkg),
    pkgRemaining > 0,
    inv1Total >= 50,
    pkgRemaining' = pkgRemaining - 1,
    inv1UsedPkg' = true,
    inv1Total' = inv1Total - 50,
    inv1Status' = inv1Status, inv1Paid' = inv1Paid, inv1UsedVoucher' = inv1UsedVoucher,
    inv1PtsRedeemed' = inv1PtsRedeemed, inv1PtsEarned' = inv1PtsEarned,
    inv2Status' = inv2Status, inv2PtsRedeemed' = inv2PtsRedeemed,
    pkgTotal' = pkgTotal, voucherHolder' = voucherHolder,
    customerPts' = customerPts, customerDebt' = customerDebt, totalEarnedNet' = totalEarnedNet,
  }

  action applyVoucherInv1 = all {
    inv1Status == Draft,
    not(inv1UsedVoucher),
    voucherHolder == 0,
    inv1Total - inv1Paid > 0,
    val disc = if (30 < inv1Total - inv1Paid) 30 else inv1Total - inv1Paid
    all {
      voucherHolder' = 1,
      inv1UsedVoucher' = true,
      inv1Total' = inv1Total - disc,
    },
    inv1Status' = inv1Status, inv1Paid' = inv1Paid, inv1UsedPkg' = inv1UsedPkg,
    inv1PtsRedeemed' = inv1PtsRedeemed, inv1PtsEarned' = inv1PtsEarned,
    inv2Status' = inv2Status, inv2PtsRedeemed' = inv2PtsRedeemed,
    pkgRemaining' = pkgRemaining, pkgTotal' = pkgTotal,
    customerPts' = customerPts, customerDebt' = customerDebt, totalEarnedNet' = totalEarnedNet,
  }

  action payInv1 = all {
    inv1Status == Draft or inv1Status == Pending,
    val earned = inv1Total / 10
    val nxt = applyDelta(customerPts, customerDebt, earned)
    all {
      inv1Status' = Paid,
      inv1Paid' = inv1Total,
      inv1PtsEarned' = earned,
      customerPts' = nxt.p,
      customerDebt' = nxt.d,
      totalEarnedNet' = totalEarnedNet + earned,
    },
    inv1Total' = inv1Total, inv1UsedPkg' = inv1UsedPkg, inv1UsedVoucher' = inv1UsedVoucher,
    inv1PtsRedeemed' = inv1PtsRedeemed,
    inv2Status' = inv2Status, inv2PtsRedeemed' = inv2PtsRedeemed,
    pkgRemaining' = pkgRemaining, pkgTotal' = pkgTotal,
    voucherHolder' = voucherHolder,
  }

  action redeemOnInv2 = all {
    inv2Status == Draft,
    inv2PtsRedeemed == 0,
    customerPts > 0,
    val usePts = customerPts
    val nxt = applyDelta(customerPts, customerDebt, -usePts)
    all {
      inv2PtsRedeemed' = usePts,
      customerPts' = nxt.p,
      customerDebt' = nxt.d,
      totalEarnedNet' = totalEarnedNet - usePts,
    },
    inv2Status' = inv2Status,
    inv1Status' = inv1Status, inv1Paid' = inv1Paid, inv1Total' = inv1Total,
    inv1UsedPkg' = inv1UsedPkg, inv1UsedVoucher' = inv1UsedVoucher,
    inv1PtsRedeemed' = inv1PtsRedeemed, inv1PtsEarned' = inv1PtsEarned,
    pkgRemaining' = pkgRemaining, pkgTotal' = pkgTotal,
    voucherHolder' = voucherHolder,
  }

  action cancelInv1 = all {
    inv1Status == Draft or inv1Status == Pending or inv1Status == Paid,
    val wasPaid = (inv1Status == Paid)
    val delta = (if (wasPaid) -inv1PtsEarned else 0) + inv1PtsRedeemed
    val nxt = applyDelta(customerPts, customerDebt, delta)
    all {
      inv1Status' = Cancelled,
      inv1Paid' = 0,
      pkgRemaining' = if (inv1UsedPkg and pkgRemaining < pkgTotal) pkgRemaining + 1 else pkgRemaining,
      voucherHolder' = if (inv1UsedVoucher) 0 else voucherHolder,
      inv1UsedPkg' = false,
      inv1UsedVoucher' = false,
      customerPts' = nxt.p,
      customerDebt' = nxt.d,
      totalEarnedNet' = totalEarnedNet + delta,
      inv1PtsRedeemed' = 0,
      inv1PtsEarned' = 0,
    },
    inv1Total' = inv1Total,
    inv2Status' = inv2Status, inv2PtsRedeemed' = inv2PtsRedeemed,
    pkgTotal' = pkgTotal,
  }

  action cancelInv2 = all {
    inv2Status == Draft,
    val nxt = applyDelta(customerPts, customerDebt, inv2PtsRedeemed)
    all {
      inv2Status' = Cancelled,
      customerPts' = nxt.p,
      customerDebt' = nxt.d,
      totalEarnedNet' = totalEarnedNet + inv2PtsRedeemed,
      inv2PtsRedeemed' = 0,
    },
    inv1Status' = inv1Status, inv1Paid' = inv1Paid, inv1Total' = inv1Total,
    inv1UsedPkg' = inv1UsedPkg, inv1UsedVoucher' = inv1UsedVoucher,
    inv1PtsRedeemed' = inv1PtsRedeemed, inv1PtsEarned' = inv1PtsEarned,
    pkgRemaining' = pkgRemaining, pkgTotal' = pkgTotal,
    voucherHolder' = voucherHolder,
  }

  action step = any {
    createInv1, createInv2, applyPackageInv1, applyVoucherInv1,
    payInv1, redeemOnInv2, cancelInv1, cancelInv2
  }

  // --- Invariants (ALL MUST PASS!) ---
  val pkgBoundsInv = pkgRemaining >= 0 and pkgRemaining <= pkgTotal
  val voucherExclusiveInv = voucherHolder == 0 or (inv1UsedVoucher and inv1Status != Cancelled)
  val noOverpaymentInv = inv1Paid <= inv1Total
  val pointsNonNegativeInv = customerPts >= 0 and customerDebt >= 0 and not(customerPts > 0 and customerDebt > 0)
  val pointsConservationInv = (customerPts - customerDebt) == totalEarnedNet
  val safetyInv = pkgBoundsInv and voucherExclusiveInv and noOverpaymentInv and pointsNonNegativeInv and pointsConservationInv
}
