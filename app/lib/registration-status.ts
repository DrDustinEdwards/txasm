import type { PaymentStatus } from "./vocab";

export type StatusTone = "ok" | "warn" | "crit" | "info" | "muted";

interface StatusRow {
  status: string;
  paymentStatus: PaymentStatus;
  balanceCents: number;
  refundDue: boolean;
  paidTwice: boolean;
  refundOwedCents: number;
  feeKept: boolean;
}

/**
 * The one status a registration shows in a list, the thing an organizer has to act on first: money owed back, then a
 * balance to collect, then the plain state. The detail page spells out the rest.
 */
export function registrationStatus(row: StatusRow): {
  label: string;
  tone: StatusTone;
  rank: number;
} {
  if (row.status === "canceled") {
    if (row.refundDue) return { label: "Canceled, Refund Due", tone: "crit", rank: 1 };
    return { label: row.feeKept ? "Canceled, Fee Kept" : "Canceled", tone: "muted", rank: 6 };
  }
  if (row.paidTwice || row.refundOwedCents > 0)
    return { label: "Refund Due", tone: "crit", rank: 0 };
  if (row.balanceCents > 0) {
    return row.paymentStatus === "paid"
      ? { label: "Balance Due", tone: "warn", rank: 2 }
      : { label: "Unpaid", tone: "warn", rank: 3 };
  }
  if (row.paymentStatus === "refunded") return { label: "Refunded", tone: "info", rank: 5 };
  if (row.paymentStatus === "waived") return { label: "No Charge", tone: "ok", rank: 4 };
  return { label: "Paid", tone: "ok", rank: 4 };
}
