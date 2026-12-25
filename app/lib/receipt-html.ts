// A registration's receipt, or its invoice while it is active and unpaid: who it is for, what it is for, what is owed or
// was paid and how. The organization's name and contact come from the platform settings and the payment instructions
// from the meeting; a line with nothing to say is left out.

import { escapeHtml } from "@dustinedwards/site-runtime/html";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { formatDate } from "capsomer/behavior/time";
import { DATE_MEDIUM, formatDeadline } from "./format";
import { PRINT_LOGO, printPage } from "./print-page";
import { PAPER } from "./paper";
import { lineItems } from "./registration-lines";
import { dueCentsOf } from "./registration-money";
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS, type PaymentMethod } from "./vocab";

export interface ReceiptData {
  organization: string;
  contactEmail: string | null;
  meeting: string;
  meetingDates: string | null;
  paymentInstructions: string | null;
  registration: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    institution: string | null;
    categoryLabel: string;
    items: Array<{ label: string; quantity: number; amountCents: number }>;
    totalCents: number;
    /** What is owed (above zero) or owed back (below), from its ledger; null on one from before the ledger. */
    balanceCents: number | null;
    /** Payments taken, whether or not refunded since; and money held: those less the refunds made. */
    paymentsCents: number;
    receivedCents: number;
    /** Money held that is to be returned. */
    refundOwedCents: number;
    /** What of the price was waived. */
    waivedCents: number;
    /** Paid money kept after the refund date when a change lowered the total. */
    keptCents: number;
    currency: string;
    status: "active" | "canceled";
    paymentStatus: "unpaid" | "paid" | "refunded" | "waived";
    paymentMethod: PaymentMethod | null;
    paymentRef: string | null;
    paidAt: Date | null;
    createdAt: Date;
    /** The date after which the fee is not refunded, as the form showed it at registration; null when the meeting had none. */
    noRefundAfter: Date | null;
  };
}

/** What a registration's document is: an invoice only while the registration is active and unpaid. Every other state is
 * a receipt that says what was paid, waived or refunded; the page and its file name both follow this one rule. */
export type ReceiptKind = "invoice" | "balance" | "paid" | "waived" | "refunded" | "canceled";

type Money = Pick<
  ReceiptData["registration"],
  "status" | "paymentStatus" | "totalCents" | "balanceCents"
>;

// "balance" is the invoice of a paid registration a change made dearer: what was paid, and what is left to pay.
export function receiptKind(reg: Money): ReceiptKind {
  if (reg.paymentStatus === "unpaid") return reg.status === "canceled" ? "canceled" : "invoice";
  if (reg.paymentStatus === "paid" && reg.status === "active" && dueCentsOf(reg) > 0) {
    return "balance";
  }
  return reg.paymentStatus;
}

/** The lines at the foot of the document: what is due, what was paid, what is left, or what was paid and returned. */
function totals(kind: ReceiptKind, reg: ReceiptData["registration"]): Array<[string, number]> {
  const totalCents = reg.totalCents;
  const waived: Array<[string, number]> = reg.waivedCents > 0 ? [["Waived", reg.waivedCents]] : [];
  switch (kind) {
    case "invoice":
      // Less than the total when part of the price was waived before it went up.
      return dueCentsOf(reg) === totalCents
        ? [["Total due", totalCents]]
        : [["Total", totalCents], ...waived, ["Total due", dueCentsOf(reg)]];
    case "balance":
      return [
        ["Total", totalCents],
        ...waived,
        ["Paid so far", reg.receivedCents],
        ["Balance due", dueCentsOf(reg)],
      ];
    case "paid": {
      const back = reg.refundOwedCents;
      if (reg.receivedCents === totalCents && back === 0 && reg.keptCents === 0) {
        return [["Total paid", totalCents]];
      }
      // A change lowered the total after payment: what was paid, and what is returned or kept.
      const lines: Array<[string, number]> = [
        ["Total", totalCents],
        ...waived,
        ["Paid so far", reg.receivedCents],
      ];
      if (back > 0) lines.push(["Owed back to you", back]);
      if (reg.keptCents > 0) lines.push(["Paid, not refunded", reg.keptCents]);
      return lines;
    }
    case "waived":
      return [["No charge", 0]];
    case "refunded":
      return [
        ["Total paid", reg.paymentsCents],
        ["Refunded", reg.paymentsCents - reg.receivedCents],
      ];
    case "canceled":
      // Canceled before its payment finished: the money came all the same, and goes back.
      return reg.receivedCents > 0
        ? [
            ["Paid so far", reg.receivedCents],
            ["Owed back to you", reg.refundOwedCents],
          ]
        : [["Total due", 0]];
  }
}

const CSS = `
  .receipt { width: ${PAPER.width}; padding: 0.9in 1in; font-family: Inter, Arial, sans-serif; font-size: 10.5pt; line-height: 1.5; }
  h1 { margin: 0 0 4pt; font-family: "Source Serif 4", Georgia, serif; font-size: 26pt; font-weight: 600; color: var(--brand-blue); }
  .muted { color: var(--text-muted); }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 24pt; border-bottom: 2pt solid var(--brand-blue); padding-bottom: 10pt; margin-bottom: 14pt; }
  dl { display: grid; grid-template-columns: 1.6in 1fr; gap: 3pt 12pt; margin: 0 0 16pt; }
  dt { color: var(--text-muted); }
  dd { margin: 0; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 12pt; }
  th, td { padding: 6pt 0; border-bottom: 0.5pt solid #ccc; text-align: left; }
  td.amount, th.amount { text-align: right; font-variant-numeric: tabular-nums; }
  tfoot td { border-bottom: 0; font-weight: 600; }
  .logo { width: 1.7in; height: auto; margin-top: 6pt; }
  .instructions { white-space: pre-line; }
`;

export function renderReceipt(data: ReceiptData): string {
  const reg = data.registration;
  const kind = receiptKind(reg);
  const heading = kind === "invoice" || kind === "balance" ? "Invoice" : "Receipt";
  const money = (cents: number) => escapeHtml(formatMoney(cents, reg.currency));
  const rows = lineItems(reg)
    .map(
      (line) =>
        `<tr><td>${escapeHtml(line.label)}</td><td class="amount">${money(line.cents)}</td></tr>`,
    )
    .join("");
  const facts: Array<[string, string | null]> = [
    ["Number", reg.id.slice(0, 8).toUpperCase()],
    ["Date", formatDate(reg.paidAt ?? reg.createdAt, { ...DATE_MEDIUM })],
    ["For", `${reg.firstName} ${reg.lastName}`],
    ["Email", reg.email],
    ["Institution", reg.institution],
    ["Meeting", data.meetingDates ? `${data.meeting}, ${data.meetingDates}` : data.meeting],
    ["Registration", reg.status === "canceled" ? "Canceled" : null],
    ["Status", PAYMENT_STATUS_LABELS[reg.paymentStatus]],
    ["Paid by", reg.paymentMethod ? PAYMENT_METHOD_LABELS[reg.paymentMethod] : null],
    ["Reference", reg.paymentRef],
  ];
  const foot = totals(kind, reg)
    .map(
      ([label, cents]) =>
        `<tr><td>${escapeHtml(label)}</td><td class="amount">${money(cents)}</td></tr>`,
    )
    .join("");
  const body = `<section class="receipt">
  <div class="head"><div><h1>${heading}</h1><div class="muted">${escapeHtml(data.organization)}${
    data.contactEmail ? `<br />${escapeHtml(data.contactEmail)}` : ""
  }</div></div>${PRINT_LOGO}</div>
  <dl>${facts
    .filter(([, value]) => value)
    .map(([term, value]) => `<dt>${escapeHtml(term)}</dt><dd>${escapeHtml(value ?? "")}</dd>`)
    .join("")}</dl>
  <table>
    <thead><tr><th>Item</th><th class="amount">Amount</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot>${foot}</tfoot>
  </table>
  ${
    (kind === "invoice" || kind === "balance") && data.paymentInstructions
      ? `<p class="instructions">${escapeHtml(data.paymentInstructions)}</p>`
      : ""
  }
  ${
    reg.noRefundAfter
      ? `<p class="muted">Registration fees are not refunded after ${escapeHtml(formatDeadline(reg.noRefundAfter) ?? "")}.</p>`
      : ""
  }
</section>`;
  return printPage({
    title: `${heading} ${data.meeting}`,
    css: CSS,
    body,
  });
}
