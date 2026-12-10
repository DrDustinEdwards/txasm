// What the treasurer's payments list says about a payment, in one place for the page and the spreadsheet.
import { formatMoney, moneyInputValue } from "@dustinedwards/site-runtime/money";
import { words } from "./payment-notices";
import { PAYMENT_ATTEMPT_LABELS } from "./vocab";
import type { createPaymentList } from "./data-access/payment-list";

type Row = Awaited<ReturnType<ReturnType<typeof createPaymentList>["list"]>>[number];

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
    d?.kind === "reversal" ? "Reversed by PayPal" : "",
    d?.kind === "dispute" && d.open ? "Dispute open" : "",
    d?.kind === "dispute" && !d.open
      ? `Dispute resolved: ${words(d.outcome) || "no outcome given"}`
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
  "PayPal fee",
  "Net",
  "Refunded",
  "Status",
  "PayPal capture",
  "Flags",
];

const money = (cents: number | null, currency: string) =>
  cents === null ? "" : moneyInputValue(cents, currency);

export function paymentCsvRow(row: Row): unknown[] {
  return [
    (row.completedAt ?? row.createdAt).toISOString().slice(0, 10),
    row.payerName,
    row.payerEmail,
    row.covers.join("; "),
    row.currency.toUpperCase(),
    money(row.grossCents, row.currency),
    money(row.feeCents, row.currency),
    money(row.netCents, row.currency),
    money(row.refundedTotalCents, row.currency),
    PAYMENT_ATTEMPT_LABELS[row.status],
    row.captureId,
    flagLines(row).join("; "),
  ];
}

/** The sums of the rows shown: a fee or net the provider has not reported yet is left out and counted. */
export function paymentTotals(rows: Row[]) {
  const sum = (pick: (row: Row) => number | null) =>
    rows.reduce((total, row) => total + (pick(row) ?? 0), 0);
  return {
    grossCents: sum((row) => row.grossCents),
    feeCents: sum((row) => row.feeCents),
    netCents: sum((row) => row.netCents),
    refundedCents: sum((row) => (row.taken ? row.refundedTotalCents : 0)),
    withoutFee: rows.filter((row) => row.grossCents !== null && row.feeCents === null).length,
  };
}
