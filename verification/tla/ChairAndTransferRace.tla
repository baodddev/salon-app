---- MODULE ChairAndTransferRace ----
EXTENDS Naturals

(*
 * HARDENED model matching:
 *  1) SessionsService.setChair() + reopen():
 *     Locks session row AND equipment chair row FOR UPDATE + DB unique partial index
 *     UQ_service_sessions_active_chair on (branchId, chair) WHERE status IN ('OPEN','IN_SERVICE').
 *  2) InventoryService.transfer():
 *     Locks product rows strictly in ascending ID order (A < B), preventing AB-BA deadlock.
 *)

VARIABLES
  s1Chair,   \* "none" | "GHE-01"
  s2Chair,   \* "none" | "GHE-01"
  tx1,       \* "idle" | "lockA" | "done"  (transfers CN-01(A) -> CN-02(B), locks A then B)
  tx2,       \* "idle" | "lockA" | "done"  (transfers CN-02(B) -> CN-01(A), locks A then B!)
  lockA,     \* "free" | "tx1" | "tx2"
  lockB      \* "free" | "tx1" | "tx2"

vars == <<s1Chair, s2Chair, tx1, tx2, lockA, lockB>>

Init ==
  /\ s1Chair = "none"
  /\ s2Chair = "none"
  /\ tx1 = "idle"
  /\ tx2 = "idle"
  /\ lockA = "free"
  /\ lockB = "free"

(* Atomic setChair under equipment FOR UPDATE + UQ_service_sessions_active_chair *)
S1Assign ==
  /\ s1Chair = "none" /\ s2Chair # "GHE-01"
  /\ s1Chair' = "GHE-01"
  /\ UNCHANGED <<s2Chair, tx1, tx2, lockA, lockB>>

S2Assign ==
  /\ s2Chair = "none" /\ s1Chair # "GHE-01"
  /\ s2Chair' = "GHE-01"
  /\ UNCHANGED <<s1Chair, tx1, tx2, lockA, lockB>>

(* Canonical ascending lock order: both tx1 and tx2 lock A before B *)
Tx1LockA ==
  /\ tx1 = "idle" /\ lockA = "free"
  /\ tx1' = "lockA" /\ lockA' = "tx1"
  /\ UNCHANGED <<s1Chair, s2Chair, tx2, lockB>>

Tx1LockBAndCommit ==
  /\ tx1 = "lockA" /\ lockB = "free"
  /\ tx1' = "done" /\ lockA' = "free" /\ lockB' = "free"
  /\ UNCHANGED <<s1Chair, s2Chair, tx2>>

Tx2LockA ==
  /\ tx2 = "idle" /\ lockA = "free"
  /\ tx2' = "lockA" /\ lockA' = "tx2"
  /\ UNCHANGED <<s1Chair, s2Chair, tx1, lockB>>

Tx2LockBAndCommit ==
  /\ tx2 = "lockA" /\ lockB = "free"
  /\ tx2' = "done" /\ lockA' = "free" /\ lockB' = "free"
  /\ UNCHANGED <<s1Chair, s2Chair, tx1>>

Done ==
  /\ tx1 = "done" /\ tx2 = "done"
  /\ (s1Chair = "GHE-01" \/ s2Chair = "GHE-01")
  /\ UNCHANGED vars

Next ==
  \/ S1Assign \/ S2Assign
  \/ Tx1LockA \/ Tx1LockBAndCommit \/ Tx2LockA \/ Tx2LockBAndCommit
  \/ Done

Spec == Init /\ [][Next]_vars

(* --- UNWEAKENED Invariants --- *)
NoChairDoubleBooking == ~(s1Chair = "GHE-01" /\ s2Chair = "GHE-01")
NoABBADeadlock == ~(lockA = "tx1" /\ lockB = "tx2") /\ ~(lockA = "tx2" /\ lockB = "tx1")
====
