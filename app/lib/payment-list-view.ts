// What the treasurer's payments list says about a payment, in one place for the page and the spreadsheet.
import { formatMoney, moneyInputValue } from "@dustinedwards/site-runtime/money";
import { centralDay } from "./format";
import { PAYMENT_ATTEMPT_LABELS, PAYMENT_METHOD_LABELS, outcomeWords } from "./vocab";
import type { createPaymentList } from "./data-access/payment-list";

type Row = Awaited<ReturnType<ReturnType<typeof createPaymentList>["list"]>>[number];

/** A payment's status: how far an online one got, or how one recorded by hand was paid. */
export const paymentStatusLabel = (row: Row): string =>
  row.byHand ? PAYMENT_METHOD_LABELS[row.byHand] : PAYMENT_ATTEMPT_LABELS[row.status];

/** The flags on a payment, each as the sentence the list shows. */
export function flagLines(row: Row): string[] {
  const { flags, currency } = row;
  const d = flags.dispute;
  return [
    flags.mismatch ? "Amount differs from what was owed: check PayPal" : "",
    flags.duplicate ? "Paid twice: refund due" : "",
    flags.orphan ? "Paid, registration canceled: refund due" : "",
    flags.unassignedRefundCents > 0
      ? `Refund received, not assigned: ${formatMoney(flags.unassignedRefundCents, currency)}`
      : "",
    d?.kind === "reversal" && d.attention ? "Reversed by PayPal" : "",
    d?.kind === "dispute" && d.open ? "Dispute open" : "",
    flags.unreported ? "Dispute resolved for the payer, no amount reported: check PayPal" : "",
    d?.kind === "dispute" && !d.open && d.attention && !flags.unreported
      ? `Dispute resolved: ${outcomeWords(d.outcome) || "no outcome given"}`
      : "",
  ].filter(Boolean);
}

/** The columns of the list and its spreadsheet, in order. */
export const PAYMENT_CSV_HEADER = [
  "Paid on",
  "Payer",
  "Payer email",
  "Covered",
  "Currency",
  "Gross captured",
  "PayPal fee at capture",
  "Net at capture",
  "Refunded",
  "Status",
  "PayPal capture or reference",
  "Flags",
  "Test Payment",
];

const money = (cents: number | null, currency: string) =>
  cents === null ? "" : moneyInputValue(cents, currency);

export function paymentCsvRow(row: Row): unknown[] {
  return [
    centralDay(row.completedAt ?? row.createdAt),
    row.payerName,
    row.payerEmail,
    row.covers.join("; "),
    row.currency.toUpperCase(),
    money(row.grossCents, row.currency),
    money(row.feeCents, row.currency),
    money(row.netCents, row.currency),
    money(row.refundedTotalCents, row.currency),
    paymentStatusLabel(row),
    row.captureId,
    flagLines(row).join("; "),
    row.pretend ? "Yes" : "",
  ];
}

/**
 * The sums of the rows shown, one set for each currency (money of two currencies is never added), and a test meeting's
 * pretend payments apart from its real ones. Fee and net are the figures at capture: a payment refunded since keeps
 * them, and a payment with none on file is left out and counted.
 */
export function paymentTotals(rows: Row[]) {
  const sum = (own: Row[], pick: (row: Row) => number | null) =>
    own.reduce((total, row) => total + (pick(row) ?? 0), 0);
  const keyOf = (row: Row) => `${row.currency}${row.pretend ? " pretend" : ""}`;
  return [...new Set(rows.map(keyOf))].sort().map((key) => {
    const own = rows.filter((row) => keyOf(row) === key);
    const [{ currency, pretend }] = own;
    return {
      currency,
      pretend,
      payments: own.length,
      grossCents: sum(own, (row) => row.grossCents),
      feeCents: sum(own, (row) => row.feeCents),
      netCents: sum(own, (row) => row.netCents),
      refundedCents: sum(own, (row) => (row.taken ? row.refundedTotalCents : 0)),
      withoutFee: own.filter((row) => row.grossCents !== null && row.feeCents === null).length,
    };
  });
}
