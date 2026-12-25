// The mail about a payment that did not end as the payer expected, and the organizers' mail about a dispute. Pure: the
// text is built here and sent by notify.server.ts through the site's one mail path. Each says what happened, what
// happens next and who to write to; the contact address is the one in Settings, never written here.
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { formatDate } from "capsomer/behavior/time";
import { DATE_MEDIUM } from "./format";
import { type EmailContent, plainMail } from "./email.server";
import { BUYER_FAVOR, outcomeWords, words } from "./vocab";

/** The kinds that go to the person who paid. */
export type PayerProblem = "duplicate" | "mismatch" | "orphan" | "denied" | "closed";

/** Where to write: the settings' address, else the site's Contact page. */
const contactLine = (contact: string | null, origin: string) =>
  contact ? `write to ${contact}.` : `use the Contact page, ${origin}/contact.`;

export function payerProblemNotice(
  kind: PayerProblem,
  input: {
    amountCents: number;
    currency: string;
    meetingName: string;
    origin: string;
    contact: string | null;
  },
): EmailContent {
  const paid = formatMoney(input.amountCents, input.currency);
  const mine = { label: "Open My Registrations", url: `${input.origin}/my/registrations` };
  const contact = `Questions: ${contactLine(input.contact, input.origin)}`;
  if (kind === "duplicate") {
    return plainMail(
      `Second payment received for ${input.meetingName}`,
      [
        `Your payment of ${paid} for ${input.meetingName} was received, but the registrations it covered were already paid by another payment or record.`,
        "Please do not pay again: those registrations are already paid.",
        `For the second payment, ${contactLine(input.contact, input.origin)}`,
      ],
      mine,
    );
  }
  if (kind === "mismatch") {
    return plainMail(
      `Payment needs a check for ${input.meetingName}`,
      [
        `Your payment of ${paid} for ${input.meetingName} was received, but its amount is not the one owed for your registrations, so they are not marked paid.`,
        "Please do not pay again.",
        `About this payment, ${contactLine(input.contact, input.origin)}`,
      ],
      mine,
    );
  }
  if (kind === "orphan") {
    return plainMail(
      `Payment could not be applied for ${input.meetingName}`,
      [
        `Your payment of ${paid} for ${input.meetingName} was received, but a registration it covered was canceled before the payment finished, so that part was not applied to a registration.`,
        `About this payment, ${contactLine(input.contact, input.origin)}`,
      ],
      mine,
    );
  }
  if (kind === "closed") {
    return plainMail(
      `Nothing was charged for ${input.meetingName}`,
      [
        `Your registrations for ${input.meetingName} changed after you approved a payment of ${paid}, so it was not taken.`,
        "My Registrations shows what is still owed, if anything.",
        contact,
      ],
      mine,
    );
  }
  return plainMail(
    `Payment not accepted for ${input.meetingName}`,
    [
      `PayPal did not accept your payment of ${paid} for ${input.meetingName}. Your registrations are not paid.`,
      "You can pay again from My Registrations. If your PayPal account shows a charge for this payment, write to us.",
      contact,
    ],
    mine,
  );
}

export type OrganizerKind = "dispute_opened" | "dispute_resolved" | "reversed";

export function organizerNotice(
  kind: OrganizerKind,
  input: {
    meetingName: string;
    paymentsUrl: string;
    captureId: string | null;
    currency: string;
    amountCents: number | null;
    returnedCents: number;
    reason: string | null;
    status: string;
    outcome: string | null;
    respondBy: Date | null;
  },
): EmailContent {
  const money = (cents: number) => formatMoney(cents, input.currency);
  const what =
    input.amountCents === null ? "a payment" : `a payment of ${money(input.amountCents)}`;
  const capture = input.captureId ? ` (PayPal transaction ${input.captureId})` : "";
  const action = { label: "Open the Payments List", url: input.paymentsUrl };
  if (kind === "reversed") {
    return plainMail(
      `PayPal reversed a payment for ${input.meetingName}`,
      [
        `PayPal reversed ${what} for ${input.meetingName}${capture}. The money left the account.`,
        `${money(input.returnedCents)} is recorded as returned to the payer. Check the registrations it covered on the Payments list.`,
      ],
      action,
    );
  }
  if (kind === "dispute_opened") {
    return plainMail(
      `Payment dispute opened for ${input.meetingName}`,
      [
        `PayPal reports a dispute on ${what} for ${input.meetingName}${capture}.`,
        `Reason: ${words(input.reason) || "not given"}. Status: ${words(input.status)}.`,
        ...(input.respondBy
          ? [`PayPal needs the answer by ${formatDate(input.respondBy, { ...DATE_MEDIUM })}.`]
          : []),
        "Answer it in PayPal. The registrations it covered are flagged on the Payments list.",
      ],
      action,
    );
  }
  return plainMail(
    `Payment dispute resolved for ${input.meetingName}`,
    [
      `The dispute on ${what} for ${input.meetingName}${capture} is resolved.`,
      `Outcome: ${outcomeWords(input.outcome) || "not given"}.`,
      input.returnedCents > 0
        ? `${money(input.returnedCents)} went back to the payer and is recorded as a refund.`
        : input.outcome === BUYER_FAVOR
          ? "PayPal decided for the payer but gave no amount returned, so none is recorded. Check the dispute in PayPal."
          : "No money is recorded as returned to the payer.",
    ],
    action,
  );
}
