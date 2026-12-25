export const title = "Chair double-booking & Inventory transfer AB-BA deadlock";

export const state = (v: any) => ({
  Chairs: `s1=${v.s1Chair}, s2=${v.s2Chair}`,
  Transfer: `tx1=${v.tx1}(A=${v.lockA}), tx2=${v.tx2}(B=${v.lockB})`,
});

export const step = (action: string) => {
  switch (action) {
    case "S1CheckFree": return "session 1 sees GHE-01 free";
    case "S2CheckFree": return "session 2 sees GHE-01 free";
    case "S1Assign": return "session 1 assigns GHE-01";
    case "S2Assign": return "session 2 assigns GHE-01";
    case "Tx1LockA": return "transfer 1->2 locks CN-01";
    case "Tx1LockBAndCommit": return "transfer 1->2 locks CN-02 & commits";
    case "Tx2LockB": return "transfer 2->1 locks CN-02";
    case "Tx2LockAAndCommit": return "transfer 2->1 locks CN-01 & commits";
    case "Done": return null;
    default: return action;
  }
};
