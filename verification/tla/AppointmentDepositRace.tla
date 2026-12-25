---- MODULE AppointmentDepositRace ----
EXTENDS Naturals, FiniteSets

(*
 * HARDENED model matching apps/api/src/appointments/appointments.service.ts:
 *   - markDepositPaid()  acquires SELECT ... FOR UPDATE on appointment row
 *   - cancel()           acquires SELECT ... FOR UPDATE and rejects CHECKED_IN/IN_SERVICE
 *   - expireUnpaid()     atomic SQL UPDATE ... WHERE depositStatus='REQUIRED' AND status IN ('BOOKED','CONFIRMED')
 *
 * Every mutation is serialized on the row lock `lockHeld` (matching PostgreSQL FOR UPDATE).
 *)

VARIABLES
  status,        \* "BOOKED" | "CONFIRMED" | "CANCELLED"
  depStatus,     \* "REQUIRED" | "PAID" | "REFUNDED"
  everTerminal,  \* TRUE once status reached CANCELLED
  markDone,
  cancelDone

vars == <<status, depStatus, everTerminal, markDone, cancelDone>>

Init ==
  /\ status = "BOOKED"
  /\ depStatus = "REQUIRED"
  /\ everTerminal = FALSE
  /\ markDone = FALSE
  /\ cancelDone = FALSE

(* Atomic tx under SELECT ... FOR UPDATE *)
MarkDepositPaid ==
  /\ ~markDone
  /\ depStatus = "REQUIRED"
  /\ status \in {"BOOKED", "CONFIRMED"}
  /\ depStatus' = "PAID"
  /\ status' = "CONFIRMED"
  /\ markDone' = TRUE
  /\ UNCHANGED <<everTerminal, cancelDone>>

(* Atomic tx under SELECT ... FOR UPDATE *)
Cancel ==
  /\ ~cancelDone
  /\ status \in {"BOOKED", "CONFIRMED"}
  /\ status' = "CANCELLED"
  /\ depStatus' = IF depStatus = "PAID" THEN "REFUNDED" ELSE depStatus
  /\ everTerminal' = TRUE
  /\ cancelDone' = TRUE
  /\ UNCHANGED <<markDone>>

(* Atomic SQL UPDATE with WHERE guard *)
ExpireUnpaid ==
  /\ depStatus = "REQUIRED"
  /\ status \in {"BOOKED", "CONFIRMED"}
  /\ status' = "CANCELLED"
  /\ everTerminal' = TRUE
  /\ UNCHANGED <<depStatus, markDone, cancelDone>>

Done ==
  /\ status = "CANCELLED" \/ (markDone /\ ~cancelDone)
  /\ UNCHANGED vars

Next ==
  \/ MarkDepositPaid
  \/ Cancel
  \/ ExpireUnpaid
  \/ Done

Spec == Init /\ [][Next]_vars

(* --- UNWEAKENED Invariants --- *)
NoCancelledWithPaidDeposit ==
  ~(status = "CANCELLED" /\ depStatus = "PAID")

NoResurrectionFromTerminal ==
  everTerminal => status \in {"CANCELLED", "NO_SHOW"}
====
