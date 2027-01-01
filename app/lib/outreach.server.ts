// Sending a batch of mail a chair asked for, through the site's one mail path (email.server.ts), and writing each result
// to the meeting's sent-mail log (data-access/email-log.ts). Server-only; the data layer never imports the mailer, so the
// two meet here.

import { logEvent } from "@dustinedwards/site-runtime/log";
import type { Actor, DataAccess } from "./data-access";
import type { SentEmailKind } from "./vocab";
import {
  announcementEmail,
  type EmailContent,
  decisionEmail,
  draftReminderEmail,
  presenterReminderEmail,
  presenterTimesEmail,
  reviewReminderEmail,
} from "./email.server";
import { ALREADY_SENT, logged, sendDeliverable } from "./deliverability.server";
import { formatDeadline } from "./format";
import { slotWhen } from "./meeting-display";
import { type OutreachResult, outreachSummary } from "./outreach-summary";
import type { ReminderRole } from "./data-access/reminders";

interface Outgoing extends EmailContent {
  to: string;
  name?: string | null;
}

/** The most one click mails, so a batch stays inside the Worker's subrequest budget; a chair sends the rest again. */
const MAIL_BATCH = 40;

/** A person who was actually mailed this recently (a send made while email is off does not count) is not mailed again. */
const RECENT_MS = 12 * 60 * 60 * 1000;

// An address whose mail failed in the last 12 hours goes behind the ones not tried yet, so a batch of failures does not
// hold the same first places on every send.
const untriedFirst = <T>(fresh: Array<[string, T]>, recent: Map<string, unknown>) =>
  [...fresh].sort(([a], [b]) => Number(recent.has(a)) - Number(recent.has(b)));

// Each mail is claimed in the log before it goes and settled after, so a run that stops part way, or a second click at
// the same moment, mails no one twice.
async function sendLogged(
  env: Env,
  da: DataAccess,
  actor: Actor,
  editionId: string,
  kind: SentEmailKind,
  messages: Outgoing[],
): Promise<OutreachResult> {
  const result: OutreachResult = { sent: 0, notSent: 0, failed: 0, skipped: 0 };
  const names = messages.length > 0 ? await da.settings.get() : undefined;
  const testMeeting = (await da.testMeetings.find({ editionId }))?.isTest === true;
  for (const message of messages) {
    const row = { editionId, kind, toName: message.name ?? null, subject: message.subject };
    let claimed: string | null = null;
    const outcome = await sendDeliverable(
      env,
      { to: message.to, subject: message.subject, text: message.text, plain: message.plain },
      { names, testMeeting },
      async (to) => {
        const since = new Date(Date.now() - RECENT_MS);
        claimed = await da.emailLog.claim(actor, { ...row, toEmail: to }, since);
        return claimed !== null;
      },
    );
    if (!outcome.sent && outcome.code === ALREADY_SENT) {
      result.skipped += 1;
      continue;
    }
    if (claimed) await da.emailLog.settle(actor, editionId, claimed, logged(outcome));
    else await da.emailLog.record(actor, [{ ...row, ...logged(outcome) }]);
    if (outcome.sent) result.sent += 1;
    else if (outcome.code === "not_configured") result.notSent += 1;
    else {
      result.failed += 1;
      result.firstError ??= outcome.code;
    }
  }
  return result;
}

const REMINDER_KINDS = {
  reviewer: "reviewer_reminder",
  judge: "judge_reminder",
  author: "draft_reminder",
} as const;

/**
 * Emails each reviewer, judge, or author who has not finished the list of what is left, and logs each send. A person
 * emailed in the last 12 hours is skipped, so a second click does not send twice; one click mails at most MAIL_BATCH
 * people.
 */
export async function remindOpenWork(
  env: Env,
  da: DataAccess,
  actor: Actor,
  edition: {
    id: string;
    name: string;
    reviewDeadline: Date | null;
    submissionDeadline?: Date | null;
  },
  role: ReminderRole | "author",
  note: string,
): Promise<{ summary: string }> {
  const kind = REMINDER_KINDS[role];
  const [work, recent] = await Promise.all([
    role === "author"
      ? da.reminders.openDrafts(actor, edition.id)
      : da.reminders.openWork(actor, edition.id, role),
    da.emailLog.lastSent(actor, edition.id, kind, new Date(Date.now() - RECENT_MS)),
  ]);
  const fresh = work.filter((person) => recent.get(person.email.toLowerCase())?.outcome !== "sent");
  const batch = fresh.slice(0, MAIL_BATCH);
  const mailFor = (open: (typeof work)[number]["open"]) => {
    const titles = open.map((item) => item.title);
    if (role === "author") {
      const page = open.length === 1 ? `/abstracts/${open[0].abstractId}/edit` : "/my/abstracts";
      return draftReminderEmail({
        meetingName: edition.name,
        titles,
        deadline: formatDeadline(edition.submissionDeadline),
        note,
        url: `${env.BETTER_AUTH_URL}${page}`,
      });
    }
    return reviewReminderEmail({
      meetingName: edition.name,
      who: role,
      titles,
      due:
        role === "reviewer" && edition.reviewDeadline
          ? formatDeadline(edition.reviewDeadline)
          : null,
      note,
      url: `${env.BETTER_AUTH_URL}${role === "judge" ? "/judging" : "/review"}`,
    });
  };
  const result = await sendLogged(
    env,
    da,
    actor,
    edition.id,
    kind,
    batch.map((person) => ({
      to: person.email,
      name: person.name,
      ...mailFor(person.open),
    })),
  );
  const later = fresh.length - batch.length;
  return {
    summary:
      outreachSummary(result, work.length - fresh.length) +
      (later > 0 ? ` ${later} more are left: send again.` : ""),
  };
}

/** Emails the presenters of accepted abstracts who have not registered, once each, in the chair's words. */
export async function remindPresenters(
  env: Env,
  da: DataAccess,
  actor: Actor,
  edition: { id: string; name: string; slug: string },
  input: { subject: string; message: string },
): Promise<{ summary: string }> {
  const [rows, recent] = await Promise.all([
    da.presenters.listForEdition(actor, edition.id),
    da.emailLog.lastSent(actor, edition.id, "presenter_reminder", new Date(Date.now() - RECENT_MS)),
  ]);
  const unregistered = new Map<string, string>();
  for (const abs of rows) {
    for (const person of abs.presenters) {
      if (!person.registrationId && person.email) unregistered.set(person.email, person.name);
    }
  }
  const fresh = untriedFirst(
    [...unregistered].filter(([email]) => recent.get(email)?.outcome !== "sent"),
    recent,
  );
  const batch = fresh.slice(0, MAIL_BATCH);
  const registerUrl = `${env.BETTER_AUTH_URL}/meetings/${edition.slug}/register`;
  const result = await sendLogged(
    env,
    da,
    actor,
    edition.id,
    "presenter_reminder",
    batch.map(([email, name]) => ({
      to: email,
      name,
      ...presenterReminderEmail({
        meetingName: edition.name,
        subject: input.subject,
        message: input.message,
        registerUrl,
      }),
    })),
  );
  const later = fresh.length - batch.length;
  return {
    summary:
      outreachSummary(result, unregistered.size - fresh.length) +
      (later > 0 ? ` ${later} more are left: send again.` : ""),
  };
}

/**
 * The presenters of the abstracts on the published program, each with all of theirs: everyone, those not emailed their
 * times in the last 12 hours, and the ones a click emails now. The preview and the send both read this.
 */
export async function presenterTimes(
  env: Env,
  da: DataAccess,
  actor: Actor,
  edition: { id: string; slug: string },
) {
  const [rows, recent] = await Promise.all([
    da.presenters.listForEdition(actor, edition.id),
    da.emailLog.lastSent(actor, edition.id, "presenter_times", new Date(Date.now() - RECENT_MS)),
  ]);
  const slots = await da.program.slotsFor(rows.map((abs) => abs.abstractId));
  const people = new Map<
    string,
    { name: string; items: Array<{ title: string; when: string; where: string; url: string }> }
  >();
  for (const abs of rows) {
    const slot = slots.get(abs.abstractId);
    if (!slot) continue;
    const item = {
      title: abs.title,
      when: slotWhen(slot),
      where: [slot.sessionTitle, slot.location].filter(Boolean).join(", "),
      url: `${env.BETTER_AUTH_URL}/meetings/${edition.slug}/abstracts/${abs.abstractId}`,
    };
    for (const person of abs.presenters) {
      if (!person.email) continue;
      const entry = people.get(person.email) ?? { name: person.name, items: [] };
      entry.items.push(item);
      people.set(person.email, entry);
    }
  }
  const fresh = untriedFirst(
    [...people].filter(([email]) => recent.get(email)?.outcome !== "sent"),
    recent,
  );
  return { scheduled: slots.size, people, fresh, batch: fresh.slice(0, MAIL_BATCH) };
}

/** Emails presenterTimes' batch their day, time, session, and room, one mail per person, and logs each send. */
export async function emailPresenterTimes(
  env: Env,
  da: DataAccess,
  actor: Actor,
  edition: { id: string; name: string; slug: string },
  note: string | null,
): Promise<{ summary: string }> {
  const { people, fresh, batch } = await presenterTimes(env, da, actor, edition);
  const programUrl = `${env.BETTER_AUTH_URL}/meetings/${edition.slug}/program`;
  const result = await sendLogged(
    env,
    da,
    actor,
    edition.id,
    "presenter_times",
    batch.map(([email, person]) => ({
      to: email,
      name: person.name,
      ...presenterTimesEmail({ meetingName: edition.name, note, items: person.items, programUrl }),
    })),
  );
  const later = fresh.length - batch.length;
  return {
    summary:
      outreachSummary(result, people.size - fresh.length) +
      (later > 0 ? ` ${later} more are left: send again.` : ""),
  };
}

/** The addresses of the people registered for a meeting now, one each: everyone, or those with a balance due. */
export async function registeredAddresses(da: DataAccess, actor: Actor, editionId: string) {
  // A deleted account's registration is kept for the payment record only.
  const rows = (await da.registrations.listForEdition(actor, editionId)).filter(
    (row) => row.status === "active" && !row.accountDeletedAt,
  );
  const unique = (list: typeof rows) =>
    [
      ...new Map(
        list.map((row) => [row.email, `${row.firstName} ${row.lastName}`.trim()] as const),
      ),
    ].sort(([a], [b]) => (a < b ? -1 : 1));
  return { all: unique(rows), owing: unique(rows.filter((row) => row.balanceCents > 0)) };
}

/**
 * Emails the people registered in the organizer's words, MAIL_BATCH of them starting past `after`. `next` is where the
 * following batch starts, null at the end. Someone sent the same subject in the last 12 hours is skipped.
 */
export async function emailRegistered(
  env: Env,
  da: DataAccess,
  actor: Actor,
  editionId: string,
  input: { subject: string; message: string; to: "all" | "owing"; after: string },
): Promise<{ batch: OutreachResult; next: string | null }> {
  const [edition, addresses] = await Promise.all([
    da.editions.getById(actor, editionId),
    registeredAddresses(da, actor, editionId),
  ]);
  const left = addresses[input.to].filter(([email]) => email > input.after);
  const people = left.slice(0, MAIL_BATCH);
  const mail = announcementEmail({
    ...input,
    meetingName: edition.name,
    meetingUrl: `${env.BETTER_AUTH_URL}/meetings/${edition.slug}`,
  });
  const batch = await sendLogged(
    env,
    da,
    actor,
    editionId,
    "announcement",
    people.map(([email, name]) => ({ to: email, name, ...mail })),
  );
  return { batch, next: left.length > people.length ? people[people.length - 1][0] : null };
}

/** The decision mailer data-access takes, with each send written to the meeting's sent log as well. */
export function loggedDecisionSender(env: Env, da: DataAccess, actor: Actor, editionId: string) {
  return async (
    payload: Omit<Parameters<typeof decisionEmail>[0], "names" | "origin"> & { to: string },
  ) => {
    const names = await da.settings.get();
    const mail = decisionEmail({ ...payload, names, origin: env.BETTER_AUTH_URL });
    const testMeeting = (await da.testMeetings.find({ editionId }))?.isTest === true;
    const outcome = await sendDeliverable(env, { to: payload.to, ...mail }, { names, testMeeting });
    const log = da.emailLog.record(actor, [
      { editionId, kind: "decision", subject: mail.subject, ...logged(outcome) },
    ]);
    // The mail has gone: a log that cannot be written does not make it a failed send, which would mail the author again.
    await log.catch((error: unknown) =>
      logEvent("decision_log_failed", { error: String(error) }, { level: "error" }),
    );
    return outcome;
  };
}
