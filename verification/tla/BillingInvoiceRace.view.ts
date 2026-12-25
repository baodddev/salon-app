export const title = "Concurrent createFromSession (no lock on session, no unique index, unlocked planUse)";

export const state = (v: any) => ({
  Invoices: `${v.activeInvoices} active / ${v.depositCredits} deposit credit`,
  Package: `${v.pkgRem} left`,
  Req1: v.r1 === "done" && v.r1SkipPromo && !v.r1GotPkg ? "lost promo!" : v.r1,
  Req2: v.r2 === "done" && v.r2SkipPromo && !v.r2GotPkg ? "lost promo!" : v.r2,
});

export const step = (action: string) => {
  switch (action) {
    case "R1CheckNone": return "request 1 sees no invoice";
    case "R2CheckNone": return "request 2 sees no invoice";
    case "R1PlanUse": return "request 1 plans package use";
    case "R2PlanUse": return "request 2 plans package use";
    case "R1Finish": return "request 1 saves invoice & consumes package";
    case "R2Finish": return "request 2 saves invoice & consumes package";
    case "Done": return null;
    default: return action;
  }
};
