// A registration's receipt, or its invoice while it is unpaid: who it is for, what it is for, what is owed or was paid and
// how. The organization's name and contact come from the platform settings and the payment instructions from the meeting;
// a line with nothing to say is left out.

import { escapeHtml } from "@dustinedwards/site-runtime/html";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { formatDate } from "capsomer/behavior/time";
import { DATE_MEDIUM } from "./format";
import { printPage } from "./print-page";
import { lineItems } from "./registration-lines";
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
    currency: string;
    paymentStatus: "unpaid" | "paid" | "refunded" | "waived";
    paymentMethod: PaymentMethod | null;
    paymentRef: string | null;
    paidAt: Date | null;
    createdAt: Date;
  };
}

const CSS = `
  .receipt { width: 8.5in; padding: 0.9in 1in; font-family: Inter, Arial, sans-serif; font-size: 10.5pt; line-height: 1.5; }
  h1 { margin: 0 0 4pt; font-family: "Source Serif 4", Georgia, serif; font-size: 26pt; font-weight: 600; color: var(--brand-blue); }
  .muted { color: var(--text-muted); }
  .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2pt solid var(--brand-blue); padding-bottom: 10pt; margin-bottom: 14pt; }
  dl { display: grid; grid-template-columns: 1.6in 1fr; gap: 3pt 12pt; margin: 0 0 16pt; }
  dt { color: var(--text-muted); }
  dd { margin: 0; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 12pt; }
  th, td { padding: 6pt 0; border-bottom: 0.5pt solid #ccc; text-align: left; }
  td.amount, th.amount { text-align: right; font-variant-numeric: tabular-nums; }
  tfoot td { border-bottom: 0; font-weight: 600; }
  .instructions { white-space: pre-line; }
`;

export function renderReceipt(data: ReceiptData): string {
  const reg = data.registration;
  const paid = reg.paymentStatus === "paid" || reg.paymentStatus === "waived";
  const heading = paid ? "Receipt" : "Invoice";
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
    ["Status", PAYMENT_STATUS_LABELS[reg.paymentStatus]],
    ["Paid by", reg.paymentMethod ? PAYMENT_METHOD_LABELS[reg.paymentMethod] : null],
    ["Reference", reg.paymentRef],
  ];
  const body = `<section class="receipt">
  <div class="head"><div><h1>${heading}</h1><div class="muted">${escapeHtml(data.organization)}${
    data.contactEmail ? `<br />${escapeHtml(data.contactEmail)}` : ""
  }</div></div></div>
  <dl>${facts
    .filter(([, value]) => value)
    .map(([term, value]) => `<dt>${escapeHtml(term)}</dt><dd>${escapeHtml(value ?? "")}</dd>`)
    .join("")}</dl>
  <table>
    <thead><tr><th>Item</th><th class="amount">Amount</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td>${paid ? "Total paid" : "Total due"}</td><td class="amount">${money(reg.totalCents)}</td></tr></tfoot>
  </table>
  ${
    !paid && data.paymentInstructions
      ? `<p class="instructions">${escapeHtml(data.paymentInstructions)}</p>`
      : ""
  }
</section>`;
  return printPage({
    title: `${heading} ${data.meeting}`,
    page: "letter",
    css: CSS,
    body,
  });
}
