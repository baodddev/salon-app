export const title = "Appointment deposit race (markDepositPaid vs cancel / expireUnpaidDeposits)";

export const state = (v: any) => {
  const appt =
    v.status === "CANCELLED"
      ? "Cancelled"
      : v.status === "CONFIRMED"
        ? "Confirmed"
        : "Booked";
  const dep =
    v.depStatus === "PAID"
      ? "deposit paid"
      : v.depStatus === "REFUNDED"
        ? "deposit refunded"
        : "deposit required";
  const inflight = [
    v.markStep === "loaded" ? "deposit read in flight" : "",
    v.cancelStep === "loaded" ? "cancel read in flight" : "",
  ].filter(Boolean);
  return [appt, `${dep}${inflight.length ? ` · ${inflight.join(", ")}` : ""}`];
};

export const step = (action: string) => {
  switch (action) {
    case "MarkDepositRead": return "staff reads appointment to mark deposit";
    case "MarkDepositWrite": return "staff saves deposit as paid";
    case "CancelRead": return "cancel reads appointment";
    case "CancelWrite": return "cancel saves cancelled";
    case "ExpireUnpaid": return "cron expires unpaid deposit";
    case "Done": return null;
    default: return action;
  }
};
