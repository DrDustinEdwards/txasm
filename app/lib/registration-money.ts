// What a registration owes and has been paid, in whole cents. A registration's ledger (registration_entry) holds every
// money move as a signed row, and its balance is their sum: above zero the registrant owes it, below zero it is owed
// back. The balance is cached on the registration (balance_cents), so a list needs no entries to say who owes. A
// registration from before the ledger has no balance cached, and its payment status says what it owes.

export type EntryKind =
  | "charge"
  | "adjustment"
  | "payment"
  | "refund"
  | "waiver"
  | "kept"
  | "transfer";

export interface Money {
  kind: EntryKind;
  amountCents: number;
  /** The online payment it belongs to, and what was written beside it, on an entry that has them. */
  paymentId?: string | null;
  note?: string | null;
}

type Facts = {
  paymentStatus: "unpaid" | "paid" | "refunded" | "waived";
  totalCents: number;
  balanceCents: number | null;
};

/**
 * What is owed (above zero) or owed back (below zero), from the cached balance, else from the payment status. A refunded
 * registration owes nothing: its money went back, and the ledger sum (the charge stands against the refund) is not a debt.
 */
const balanceOf = (row: Facts): number =>
  row.paymentStatus === "refunded"
    ? 0
    : (row.balanceCents ?? (row.paymentStatus === "unpaid" ? row.totalCents : 0));

/** What is still to be paid: all of it while unpaid, only the difference once a change made a paid registration dearer. */
export const dueCentsOf = (row: Facts): number => Math.max(0, balanceOf(row));

/** Paid money past what the registration costs, to be returned. */
export const owedBackCentsOf = (row: Facts): number => Math.max(0, -balanceOf(row));

/**
 * Money held that is to be returned. An active registration, and one canceled after its refund date, is owed only what
 * was paid past its price; one canceled in time, or before its payment finished (still unpaid), is owed all of it.
 */
export const refundOwedCentsOf = (
  row: Facts & { status: string },
  receivedCents: number,
  pastRefundDate: boolean,
): number =>
  row.status === "active" || (pastRefundDate && row.paymentStatus !== "unpaid")
    ? Math.min(owedBackCentsOf(row), receivedCents)
    : receivedCents;

export interface Summary {
  /** The sum of every entry: owed above zero, owed back below. */
  balanceCents: number;
  /** Money held: payments taken less refunds made. */
  receivedCents: number;
  /** Paid money the branch keeps after the refund date. */
  keptCents: number;
  /** Payments taken and not reversed, whether or not refunded since. */
  paymentsCents: number;
  waivedCents: number;
}

/** The note on the waiver written beside a refund that was not owed back: the price is forgiven by that much. */
export const REFUND_WAIVER_NOTE = "Refunded without a change of price";

const sum = (entries: Money[], kind: EntryKind) =>
  entries.filter((e) => e.kind === kind).reduce((total, e) => total + e.amountCents, 0);

// 0 - n, not -n: no sum of nothing is ever negative zero.
const negate = (n: number) => 0 - n;

export function summarize(entries: Money[]): Summary {
  return {
    balanceCents: entries.reduce((total, e) => total + e.amountCents, 0),
    receivedCents: negate(sum(entries, "payment") + sum(entries, "refund")),
    keptCents: sum(entries, "kept"),
    paymentsCents: negate(sum(entries, "payment")),
    waivedCents: negate(sum(entries, "waiver")),
  };
}

/** What a ledger holds of one online payment: its share less what was reversed or refunded of it; null when it is not on it. */
export function heldOfPayment(ledger: Money[], paymentId: string): number | null {
  const own = ledger.filter((e) => e.paymentId === paymentId);
  if (!own.some((e) => e.kind === "payment")) return null;
  return Math.max(0, summarize(own).receivedCents);
}

/**
 * The money a ledger holds, by the online payment it came from (null: recorded by hand), oldest first; only the payments
 * that still hold some. A reversal (a payment or refund entry of the other sign, paymentReversals) takes out every
 * payment and refund before it. The ledger is in the order it was written.
 */
export function heldByPayment(ledger: Money[]): Map<string | null, number> {
  const held = new Map<string | null, number>();
  for (const { kind, amountCents, paymentId = null } of ledger) {
    if (kind !== "payment" && kind !== "refund") continue;
    if (kind === "payment" ? amountCents > 0 : amountCents < 0) held.clear();
    else held.set(paymentId, (held.get(paymentId) ?? 0) - amountCents);
  }
  return new Map([...held].filter(([, cents]) => cents > 0));
}

/** The entries a registration from before the ledger implies: its charge, and what its payment status says happened. */
export function impliedEntries(row: Facts): Money[] {
  const total = row.totalCents;
  const charge: Money = { kind: "charge", amountCents: total };
  if (row.paymentStatus === "paid") return [charge, { kind: "payment", amountCents: -total }];
  if (row.paymentStatus === "refunded") {
    return [
      charge,
      { kind: "payment", amountCents: -total },
      { kind: "refund", amountCents: total },
    ];
  }
  if (row.paymentStatus === "waived") return [charge, { kind: "waiver", amountCents: -total }];
  return [charge];
}

/** The payment status the ledger says: paid while money is held, refunded once all of it was returned, waived when nothing is owed and none was paid. */
export function statusOf(
  summary: Summary,
  totalCents: number,
): "unpaid" | "paid" | "refunded" | "waived" {
  if (summary.receivedCents > 0) return "paid";
  if (summary.paymentsCents > 0) return "refunded";
  if (totalCents === 0 || (summary.waivedCents > 0 && summary.balanceCents <= 0)) return "waived";
  return "unpaid";
}

/**
 * What owed back would exceed what was received once `entries` are added to `ledger`: a waived price made cheaper has its
 * waiver come down with it (a waiver entry of this amount), so no one is told they are owed money they never paid.
 */
export const unreceivedOwedBackCents = (ledger: Money[], entries: Money[]): number =>
  negate(summarize([...ledger, ...entries]).balanceCents) - summarize(ledger).receivedCents;
