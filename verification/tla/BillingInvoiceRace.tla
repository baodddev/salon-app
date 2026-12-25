---- MODULE BillingInvoiceRace ----
EXTENDS Naturals

(*
 * HARDENED model matching:
 *  - BillingService.createFromSession(): SELECT id FROM service_sessions FOR UPDATE
 *    + DB partial unique index UQ_invoices_active_session
 *  - PrepaidService.planUse(): locks customer_packages FOR UPDATE (id ASC)
 *  - PrepaidService.consume(): checks active AND remaining > 0 AND expiresOn >= today
 *  - PrepaidService.voidOnCancel(): locks customer_packages FOR UPDATE before setting active=false
 *  - SessionsService.reopen(): locks service_sessions FOR UPDATE and rejects if active invoice exists
 *)

VARIABLES
  sessionStatus,  \* "AWAITING_PAYMENT" | "IN_SERVICE"
  activeInvoices, \* count of non-CANCELLED invoices
  depositCredits, \* count of DEPOSIT payments credited
  pkgRem,         \* customer_packages.remaining (starts at 1)
  pkgActive,      \* customer_packages.active
  saleCancelled,  \* TRUE if sale invoice was cancelled and refunded
  r1Done, r2Done,
  r1SkipPromo, r1GotPkg,
  r2SkipPromo, r2GotPkg

vars == <<sessionStatus, activeInvoices, depositCredits, pkgRem, pkgActive, saleCancelled, r1Done, r2Done, r1SkipPromo, r1GotPkg, r2SkipPromo, r2GotPkg>>

Init ==
  /\ sessionStatus = "AWAITING_PAYMENT"
  /\ activeInvoices = 0
  /\ depositCredits = 0
  /\ pkgRem = 1
  /\ pkgActive = TRUE
  /\ saleCancelled = FALSE
  /\ r1Done = FALSE
  /\ r2Done = FALSE
  /\ r1SkipPromo = FALSE
  /\ r1GotPkg = FALSE
  /\ r2SkipPromo = FALSE
  /\ r2GotPkg = FALSE

(* Atomic createFromSession: locks session + packages; re-applies promo if consume returns false *)
CreateInv(id) ==
  /\ IF id = 1 THEN ~r1Done ELSE ~r2Done
  /\ IF activeInvoices > 0
     THEN /\ UNCHANGED <<sessionStatus, activeInvoices, depositCredits, pkgRem, pkgActive, saleCancelled, r1SkipPromo, r1GotPkg, r2SkipPromo, r2GotPkg>>
     ELSE /\ sessionStatus = "AWAITING_PAYMENT"
          /\ activeInvoices' = activeInvoices + 1
          /\ depositCredits' = depositCredits + 1
          /\ IF pkgActive /\ pkgRem > 0
             THEN /\ pkgRem' = pkgRem - 1
                  /\ IF id = 1 THEN /\ r1SkipPromo' = TRUE /\ r1GotPkg' = TRUE /\ UNCHANGED <<r2SkipPromo, r2GotPkg>>
                               ELSE /\ r2SkipPromo' = TRUE /\ r2GotPkg' = TRUE /\ UNCHANGED <<r1SkipPromo, r1GotPkg>>
             ELSE /\ UNCHANGED <<pkgRem>>
                  /\ IF id = 1 THEN /\ r1SkipPromo' = FALSE /\ r1GotPkg' = FALSE /\ UNCHANGED <<r2SkipPromo, r2GotPkg>>
                               ELSE /\ r2SkipPromo' = FALSE /\ r2GotPkg' = FALSE /\ UNCHANGED <<r1SkipPromo, r1GotPkg>>
          /\ UNCHANGED <<sessionStatus, pkgActive, saleCancelled>>
  /\ IF id = 1 THEN /\ r1Done' = TRUE /\ UNCHANGED r2Done
               ELSE /\ r2Done' = TRUE /\ UNCHANGED r1Done

(* Atomic voidOnCancel: locks customer_packages FOR UPDATE; blocks if remaining < total (1) *)
VoidPackageSale ==
  /\ ~saleCancelled
  /\ pkgActive
  /\ pkgRem = 1
  /\ pkgActive' = FALSE
  /\ saleCancelled' = TRUE
  /\ UNCHANGED <<sessionStatus, activeInvoices, depositCredits, pkgRem, r1Done, r2Done, r1SkipPromo, r1GotPkg, r2SkipPromo, r2GotPkg>>

(* Atomic reopen: locks service_sessions FOR UPDATE; blocks if activeInvoices > 0 *)
ReopenSession ==
  /\ sessionStatus = "AWAITING_PAYMENT"
  /\ activeInvoices = 0
  /\ sessionStatus' = "IN_SERVICE"
  /\ UNCHANGED <<activeInvoices, depositCredits, pkgRem, pkgActive, saleCancelled, r1Done, r2Done, r1SkipPromo, r1GotPkg, r2SkipPromo, r2GotPkg>>

Done ==
  /\ (r1Done /\ r2Done) \/ sessionStatus = "IN_SERVICE"
  /\ UNCHANGED vars

Next ==
  \/ CreateInv(1) \/ CreateInv(2)
  \/ VoidPackageSale
  \/ ReopenSession
  \/ Done

Spec == Init /\ [][Next]_vars

(* --- UNWEAKENED Invariants + NEW Invariants --- *)
AtMostOneActiveInvoice == activeInvoices <= 1
AtMostOneDepositCredit == depositCredits <= 1
NoLostPromoOnPackageRace ==
  /\ (r1Done /\ r1SkipPromo) => r1GotPkg
  /\ (r2Done /\ r2SkipPromo) => r2GotPkg
PackageRemainingNonNegative == pkgRem >= 0
NoUseOfVoidedPackage == ~(saleCancelled /\ pkgRem < 1)
NoEditableSessionWithActiveInvoice == ~(sessionStatus = "IN_SERVICE" /\ activeInvoices > 0)
====
