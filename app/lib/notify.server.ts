// The notices the site sends by itself when something happens to a person's own abstract, registration, payment or
// role. Each is one short mail to the account's sign-in address, sent through the site's one mail path
// (email.server.ts) and written to the meeting's sent-mail log, so a chair sees it under Sent Email whether or not
// mail is switched on. A notice never fails the action it reports: a fault here is logged and the action stands.

import { richTextPlain } from "capsomer/behavior/rich-text-field";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { getDataAccess, getNotices } from "./data-access";
import { formatDeadline } from "./format";
import { type EmailContent, plainMail } from "./email.server";
import { logged, sendDeliverable } from "./deliverability.server";
import {
  type OrganizerKind,
  organizerNotice,
  type PayerProblem,
  payerProblemNotice,
} from "./payment-notices";
import type { PaymentNoticeKind, SendReceipt } from "./payments/reconcile.server";
import type { EntryKind } from "./registration-money";
import type { SentEmailKind } from "./vocab";

type Meeting = { editionId: string; meetingName: string; meetingSlug: string; isTest?: boolean };

const titleOf = (title: string) => richTextPlain(title).trim() || "Untitled abstract";

type AbstractEvent = "submitted" | "submittedForYou" | "withdrawn";

/** An abstract was submitted (by its author, or by an organizer for them) or withdrawn, and where the author reads it. */
function abstractNotice(
  event: AbstractEvent,
  input: { title: string; meetingName: string; origin: string },
): EmailContent {
  const title = titleOf(input.title);
  const happened = event === "withdrawn" ? "withdrawn" : "submitted";
  return plainMail(
    `Your abstract for ${input.meetingName} was ${happened}`,
    event === "submittedForYou"
      ? [
          `An organizer submitted your abstract "${title}" for ${input.meetingName}.`,
          "Sign in with this email address to read it and see the decision.",
        ]
      : [`Your abstract "${title}" for ${input.meetingName} was ${happened}.`],
    { label: "Open My Abstracts", url: `${input.origin}/my/abstracts` },
  );
}

type RegistrationEvent = "registered" | "paid" | "refunded" | "canceled" | "restored" | "changed";

/** What happened to a registration: who it is for, the money it moved or left to pay, and where it is. */
export function registrationNotice(
  event: RegistrationEvent,
  input: {
    firstName: string;
    lastName: string;
    categoryLabel: string;
    totalCents: number;
    /** What was recorded, for a "paid" or "refunded" notice. */
    amountCents?: number;
    currency: string;
    paymentStatus: "unpaid" | "paid" | "refunded" | "waived";
    /** What is owed (above zero) or owed back (below), from its ledger. */
    balanceCents: number;
    /** It was handed to the person it is for, who now manages it. */
    heldByAttendee?: boolean;
    /** Paid money kept after the refund date when a change lowered the total. */
    keptCents: number;
    /** The latest change made to it, for a "changed" notice. */
    change?: {
      kind: EntryKind;
      fromText: string | null;
      toText: string | null;
    } | null;
    noRefundAfter: Date | null;
    meetingName: string;
    meetingSlug: string;
    origin: string;
  },
): EmailContent {
  const who = `${input.firstName} ${input.lastName}`.trim();
  const total = formatMoney(input.totalCents, input.currency);
  const amount = formatMoney(input.amountCents ?? 0, input.currency);
  const mine = { label: "Open My Registrations", url: `${input.origin}/my/registrations` };
  const pay = {
    label: "Pay or Change the Registration",
    url: `${input.origin}/meetings/${input.meetingSlug}/register`,
  };
  const balance = Math.max(0, input.balanceCents);
  const balanceLine = balance > 0 ? [`Balance due: ${formatMoney(balance, input.currency)}.`] : [];
  if (event === "restored") {
    return plainMail(
      `Registration restored for ${input.meetingName}`,
      [
        `The registration of ${who} for ${input.meetingName} was restored.`,
        `Total: ${total}.`,
        ...balanceLine,
      ],
      balance > 0 ? pay : mine,
    );
  }
  if (event === "refunded") {
    return plainMail(
      `Refund recorded for ${input.meetingName}`,
      [
        `A refund of ${amount} was recorded for the registration of ${who} for ${input.meetingName}.`,
      ],
      mine,
    );
  }
  if (event === "canceled") {
    return plainMail(
      `Registration canceled for ${input.meetingName}`,
      [`The registration of ${who} for ${input.meetingName} was canceled.`],
      mine,
    );
  }
  if (event === "changed") {
    const owedBack = Math.max(0, -input.balanceCents);
    const kept = input.keptCents;
    const money = [
      `New total: ${total}.`,
      ...balanceLine,
      ...(owedBack > 0
        ? [
            `Amount owed back to you: ${formatMoney(owedBack, input.currency)}. An organizer will refund it.`,
          ]
        : []),
      ...(kept > 0 && input.noRefundAfter
        ? [
            `Nothing is refunded for the difference of ${formatMoney(kept, input.currency)}: registration fees are not refunded after ${formatDeadline(input.noRefundAfter)}.`,
          ]
        : []),
    ];
    if (input.change?.kind === "transfer") {
      return plainMail(
        `Registration handed over for ${input.meetingName}`,
        [
          `The registration for ${input.meetingName} was handed over: ${input.change.fromText} is now ${input.change.toText}.`,
          `Total: ${total}. No money moved.`,
          input.heldByAttendee
            ? "The new person now manages this registration once signed in with that email: they can change it, cancel it, and pay for it. You no longer see its answers or ticket, and your receipt for what you paid stays on My Registrations."
            : "You still manage this registration and its payment.",
        ],
        mine,
      );
    }
    return plainMail(
      `Registration changed for ${input.meetingName}`,
      [
        `The registration of ${who} for ${input.meetingName} was changed to ${input.change?.toText ?? input.categoryLabel}.`,
        ...money,
      ],
      balance > 0 ? pay : mine,
    );
  }
  if (event === "paid") {
    return plainMail(
      `Payment recorded for ${input.meetingName}`,
      [
        `A payment of ${amount} was recorded for the registration of ${who} for ${input.meetingName}.`,
        "The receipt is on My Registrations.",
      ],
      mine,
    );
  }
  const owes = input.totalCents > 0 && input.paymentStatus === "unpaid";
  return plainMail(
    `Registered for ${input.meetingName}`,
    [
      `${who} is registered for ${input.meetingName} (${input.categoryLabel}).`,
      `Total: ${total}.`,
      ...(input.noRefundAfter
        ? [`Registration fees are not refunded after ${formatDeadline(input.noRefundAfter)}.`]
        : []),
    ],
    owes ? pay : mine,
  );
}

/** A payment the provider took. */
function paymentNotice(input: {
  amountCents: number;
  currency: string;
  meetingName: string;
  origin: string;
}): EmailContent {
  return plainMail(
    `Payment received for ${input.meetingName}`,
    [
      `Your payment of ${formatMoney(input.amountCents, input.currency)} for ${input.meetingName} was received.`,
      "The receipt is on My Registrations.",
    ],
    { label: "Open My Registrations", url: `${input.origin}/my/registrations` },
  );
}

const ROLE_PAGES = {
  chair: {
    noun: "a chair",
    open: "Open the Meeting",
    path: (editionId: string) => `/admin/editions/${editionId}`,
  },
  reviewer: { noun: "a reviewer", open: "Open My Reviews", path: () => "/review" },
  judge: { noun: "a judge", open: "Open My Judging", path: () => "/judging" },
} as const;
export type NoticeRole = keyof typeof ROLE_PAGES;

/** A role in a meeting was given to the person. */
function roleNotice(input: {
  role: NoticeRole;
  editionId: string;
  meetingName: string;
  origin: string;
}): EmailContent {
  const { noun, open, path } = ROLE_PAGES[input.role];
  return plainMail(
    `You are ${noun} for ${input.meetingName}`,
    [`You were added as ${noun} for ${input.meetingName}.`],
    { label: open, url: `${input.origin}${path(input.editionId)}` },
  );
}

/** Sends one notice and logs it under its meeting. Never throws. */
async function deliver(
  env: Env,
  kind: SentEmailKind,
  what: string,
  build: (origin: string) => Promise<{
    to: string;
    name?: string | null;
    meeting: Meeting;
    content: EmailContent;
  } | null>,
): Promise<void> {
  try {
    const notice = await build(env.BETTER_AUTH_URL);
    if (!notice) return;
    const names = await getDataAccess(env).settings.get();
    const outcome = await sendDeliverable(
      env,
      { to: notice.to, ...notice.content },
      { names, testMeeting: notice.meeting.isTest },
    );
    await getNotices(env).log({
      editionId: notice.meeting.editionId,
      kind,
      toName: notice.name ?? null,
      subject: notice.content.subject,
      ...logged(outcome),
    });
  } catch (error) {
    logEvent(
      "notice_failed",
      { notice: what, reason: error instanceof Error ? error.message : String(error) },
      { level: "error" },
    );
  }
}

export function notifyAbstract(env: Env, abstractId: string, event: AbstractEvent) {
  return deliver(env, "abstract", `abstract_${event}`, async (origin) => {
    const row = await getNotices(env).abstract(abstractId);
    if (!row) return null;
    return {
      to: row.email,
      name: row.name,
      meeting: row,
      content: abstractNotice(event, { ...row, origin }),
    };
  });
}

export function notifyRegistration(
  env: Env,
  registrationId: string,
  event: RegistrationEvent,
  amountCents?: number,
  /** Who managed it before a hand-over: the notice of one is theirs, not the new person's. */
  gaveUp?: { email: string; name: string | null } | null,
) {
  return deliver(env, "registration", `registration_${event}`, async (origin) => {
    const row = await getNotices(env).registration(registrationId);
    if (!row) return null;
    return {
      to: gaveUp?.email ?? row.email,
      name: gaveUp ? gaveUp.name : row.name,
      meeting: row,
      content: registrationNotice(event, { ...row, amountCents, origin }),
    };
  });
}

const ORGANIZER_KINDS = new Set<PaymentNoticeKind>([
  "dispute_opened",
  "dispute_resolved",
  "reversed",
]);

// Told to the chairs, the officers with Registrations and Payments, and the settings' contact address.
async function notifyOrganizers(env: Env, paymentId: string, kind: OrganizerKind, caseId: string) {
  try {
    const notices = getNotices(env);
    const dispute = await notices.dispute(paymentId, caseId);
    if (!dispute) return;
    const settings = await getDataAccess(env).settings.get();
    const to = [
      ...new Set(
        [...(await notices.organizers(dispute.editionId)), settings.contactEmail ?? ""]
          .map((address) => address.trim().toLowerCase())
          .filter(Boolean),
      ),
    ];
    for (const address of to) {
      await deliver(env, "payment", `payment_${kind}`, async (origin) => ({
        to: address,
        meeting: dispute,
        content: organizerNotice(kind, {
          ...dispute,
          returnedCents: dispute.returnedCents,
          paymentsUrl: `${origin}/admin/editions/${dispute.editionId}/payments`,
        }),
      }));
    }
  } catch (error) {
    logEvent(
      "notice_failed",
      { notice: `payment_${kind}`, reason: error instanceof Error ? error.message : String(error) },
      { level: "error" },
    );
  }
}

/** One mail about a payment: the payer's receipt (the default), the payer's notice of what went wrong, or the organizers' notice of a dispute. */
function notifyPayment(
  env: Env,
  paymentId: string,
  kind: PaymentNoticeKind = "received",
  caseId = "",
) {
  if (ORGANIZER_KINDS.has(kind)) {
    return notifyOrganizers(env, paymentId, kind as OrganizerKind, caseId);
  }
  return deliver(
    env,
    kind === "received" ? "registration" : "payment",
    `payment_${kind}`,
    async (origin) => {
      const row = await getNotices(env).payment(paymentId);
      if (!row) return null;
      const content =
        kind === "received"
          ? paymentNotice({ ...row, origin })
          : payerProblemNotice(kind as PayerProblem, {
              ...row,
              origin,
              contact: (await getDataAccess(env).settings.get()).contactEmail,
            });
      return { to: row.email, name: row.name, meeting: row, content };
    },
  );
}

/** The mailer every payment route and the scheduled check hand to the payment code. */
export const paymentMailer =
  (env: Env): SendReceipt =>
  (paymentId, kind, caseId) =>
    notifyPayment(env, paymentId, kind, caseId);

export function notifyRole(
  env: Env,
  input: { editionId: string; email: string; role: NoticeRole },
) {
  return deliver(env, "role", "role_granted", async (origin) => {
    const meeting = await getNotices(env).meeting(input.editionId);
    if (!meeting) return null;
    return {
      to: input.email.trim().toLowerCase(),
      meeting,
      content: roleNotice({ ...meeting, role: input.role, origin }),
    };
  });
}
