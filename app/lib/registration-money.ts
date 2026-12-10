// What a registration has been paid and what is left, in whole cents. One place works these out, so the pay flow, the
// organizers' list, the receipt and the notices agree: a registration is paid up to `paidCents`, and the balance due is the
// total less that. A change of registration moves only the difference, so a paid registration can owe a balance (its type
// went up) or be owed back an amount (it went down).

interface PaidFacts {
  paymentStatus: "unpaid" | "paid" | "refunded" | "waived";
  totalCents: number;
  paidCents: number | null;
}

/**
 * What has been received for the registration. A registration paid before paid_cents existed has none stored and counts as
 * paid in full; one marked refunded, waived or not paid has received nothing.
 */
export function paidCentsOf(row: Pick<PaidFacts, "paymentStatus" | "totalCents" | "paidCents">) {
  return row.paymentStatus === "paid" ? (row.paidCents ?? row.totalCents) : 0;
}

/** What is still to be paid on an active registration: all of it while unpaid, only the difference once it is paid. */
export function balanceCentsOf(row: Pick<PaidFacts, "paymentStatus" | "totalCents" | "paidCents">) {
  if (row.paymentStatus === "waived" || row.paymentStatus === "refunded") return 0;
  return Math.max(0, row.totalCents - paidCentsOf(row));
}

/** The `paid_cents` expression for SQL, the same rule as paidCentsOf, for statements that must compare in the database. */
export const PAID_SQL =
  "CASE WHEN registration.payment_status = 'paid' THEN coalesce(registration.paid_cents, registration.total_cents) ELSE 0 END";
