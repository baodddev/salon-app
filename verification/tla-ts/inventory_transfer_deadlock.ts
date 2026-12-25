// HARDENED TLA-ts model of InventoryService.transfer() (canonical ascending ID lock order).
// Matches apps/api/src/inventory/inventory.module.ts.

let tx1 = "idle"; // "idle" | "holdsA" | "done"
let tx2 = "idle"; // "idle" | "holdsA" | "done"
let lockA = "free"; // "free" | "tx1" | "tx2"
let lockB = "free"; // "free" | "tx1" | "tx2"

export const tx1LockFirstA = () => {
  if (tx1 !== "idle" || lockA !== "free") return;
  tx1 = "holdsA";
  lockA = "tx1";
};

export const tx1LockSecondBAndCommit = () => {
  if (tx1 !== "holdsA" || lockB !== "free") return;
  tx1 = "done";
  lockA = "free";
  lockB = "free";
};

export const tx2LockFirstA = () => {
  if (tx2 !== "idle" || lockA !== "free") return;
  tx2 = "holdsA";
  lockA = "tx2";
};

export const tx2LockSecondBAndCommit = () => {
  if (tx2 !== "holdsA" || lockB !== "free") return;
  tx2 = "done";
  lockA = "free";
  lockB = "free";
};

export const noABBADeadlock = () =>
  !(lockA === "tx1" && lockB === "tx2") && !(lockA === "tx2" && lockB === "tx1");
