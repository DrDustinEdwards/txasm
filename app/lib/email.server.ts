// The site's mail: the templates below, sent by site-runtime's ./email over Cloudflare Email Service's send_email
// binding (env.SEND_EMAIL). Server-only; it reads env but not the schema or the Drizzle client, so it stays outside the
// data boundary.
//
// Mail goes out when EMAIL_ENABLED is on and the binding exists (both set in cloudflare.config.ts). Without them, as in a local
// run, sendEmail hands ./email no binding and the send comes back not_configured, logged without its body.

import { TEST_MAIL_LINE, TEST_MAIL_PREFIX } from "./test-meeting-access";
import { type Mail, type SendOutcome, sendEmail as send } from "@dustinedwards/site-runtime/email";
import { SIGN_IN_EXPIRES_IN_WORDS, type NoticeDetail } from "@dustinedwards/site-runtime/sign-in";
import {
  emailChange,
  magicLink,
  notice,
  renderEmail,
  securityNotice,
  verification,
} from "capsomer/email";
import { richTextPlain } from "capsomer/behavior/rich-text-field";

// The email config, read off env without the generated type, so a run with no binding still type-checks.
type EmailEnv = {
  EMAIL_ENABLED?: string;
  EMAIL_FROM?: string;
  EMAIL_FROM_NAME?: string;
  SEND_EMAIL?: SendEmail;
};

/** The site's names, from the platform settings (app/lib/site-names.server.ts); every mail that names the site takes them. */
export interface SiteNames {
  shortName: string;
  orgName: string;
}

export interface EmailContent {
  subject: string;
  text: string;
  html?: string;
  /** A plain message (plainMail): sendEmail lays it out on the same Capsomer template as the sign-in mail. */
  plain?: PlainBody;
}

/** A plain message's paragraphs, and the one link it leads to. */
export interface PlainBody {
  lines: string[];
  action?: { label: string; url: string };
}

/** Whether mail can go out: EMAIL_ENABLED is on and the send_email binding exists. Off, a send is a quiet no-op. */
export function emailEnabled(env: Env): boolean {
  const e = env as unknown as EmailEnv;
  return (
    ["1", "true", "on", "yes"].includes(e.EMAIL_ENABLED?.trim().toLowerCase() ?? "") &&
    Boolean(e.SEND_EMAIL)
  );
}

/**
 * One mail from the site's address, once EMAIL_ENABLED is on; each of `secrets` is cut out of a logged error. The sender's
 * name is the site's short name from the settings (`names`), so a change in Settings changes it; EMAIL_FROM_NAME is
 * only for a mail sent before the settings can be read.
 */
export function sendEmail(
  env: Env,
  { plain, ...message }: Omit<Mail, "from"> & { plain?: PlainBody },
  options: { secrets?: readonly string[]; names?: SiteNames; testMeeting?: boolean } = {},
): Promise<SendOutcome> {
  const e = env as unknown as EmailEnv;
  // A mail from a test meeting goes out as any other, so it can be seen, and says at once that it is a test.
  if (options.testMeeting) {
    const marked = inTestMeeting({ ...message, plain });
    return sendEmail(env, marked, { ...options, testMeeting: false });
  }
  const on = emailEnabled(env);
  const from = {
    email: e.EMAIL_FROM ?? "",
    name: options.names?.shortName || options.names?.orgName || e.EMAIL_FROM_NAME?.trim() || "",
  };
  const html = plain ? plainHtml(message, plain, from.name) : message.html;
  return send(on ? e.SEND_EMAIL : undefined, { ...message, html, from }, options);
}

/** A mail as a test meeting sends it: "[Test]" before the subject and a first line saying where it is from. */
export function inTestMeeting<
  T extends { subject: string; text?: string; html?: string; plain?: PlainBody },
>(mail: T): T {
  return {
    ...mail,
    subject: `${TEST_MAIL_PREFIX} ${mail.subject}`,
    text: mail.text ? `${TEST_MAIL_LINE}\n\n${mail.text}` : TEST_MAIL_LINE,
    ...(mail.html ? { html: `<p>${TEST_MAIL_LINE}</p>${mail.html}` } : {}),
    ...(mail.plain
      ? { plain: { ...mail.plain, lines: [TEST_MAIL_LINE, ...mail.plain.lines] } }
      : {}),
  };
}

// Template builders. Pure functions returning EmailContent. Plain professional
// copy, no secrets. Plain-text fields that may carry stored HTML are stripped
// with richTextPlain.

// The site's name and colors on Capsomer's mail templates.
const brandOf = (names: SiteNames) =>
  ({ name: names.shortName || names.orgName, family: "navy" }) as const;

/**
 * A plain message: a subject, paragraphs, and at most one link. The text part is the paragraphs with the link under
 * them; sendEmail makes the HTML part, where the link is a button.
 */
export function plainMail(
  subject: string,
  lines: string[],
  action?: PlainBody["action"],
): EmailContent {
  const kept = lines.map((line) => line.trim()).filter((line) => line.length > 0);
  return {
    subject,
    text: [...kept, ...(action ? [`${action.label}: ${action.url}`] : [])].join("\n\n"),
    plain: { lines: kept, action },
  };
}

// A plain message's HTML on Capsomer's notice template, under the site's name: the look of the sign-in mail. Capsomer
// takes only an https link for a button, so a local run's http link is a last paragraph instead. A mail to several
// addresses names none of them in its footer.
function plainHtml(message: Pick<Mail, "to" | "subject">, plain: PlainBody, name: string): string {
  const first = Array.isArray(message.to) ? message.to[0] : message.to;
  const to = typeof first === "string" ? first : (first?.email ?? "");
  const button = plain.action?.url.startsWith("https://") ? plain.action : undefined;
  const linkLine = plain.action && !button ? [`${plain.action.label}: ${plain.action.url}`] : [];
  return renderEmail(notice, {
    brand: { name, family: "navy" },
    to,
    title: message.subject,
    body: [...plain.lines, ...linkLine],
    action: button,
  }).html;
}

// The sign-in mail (site-runtime ./sign-in) on Capsomer's magic-link template:
// Better Auth's link untouched and the six-digit code as text, for the tab that
// asked when the link opens in another browser (the mail app's, a phone). Both
// sign in, so sendEmail is given them to cut out of a logged send error.
// Capsomer refuses a link that is not https, so it throws on a local http URL.
export function magicLinkEmail(
  to: string,
  url: string,
  code: string,
  names: SiteNames,
): EmailContent {
  return renderEmail(magicLink, {
    brand: brandOf(names),
    to,
    url,
    code,
    expiresIn: SIGN_IN_EXPIRES_IN_WORDS,
    copy: { subject: `Your ${brandOf(names).name} sign-in link` },
  });
}

// A security notice (site-runtime ./sign-in, sendSecurityNotice) on Capsomer's template: what changed, when,
// from which device, and a button to the account page. It holds no link that signs in.
export function securityNoticeEmail(
  to: string,
  detail: NoticeDetail,
  url: string,
  names: SiteNames,
): EmailContent {
  return renderEmail(securityNotice, { brand: brandOf(names), to, ...detail, url });
}

// The two mails of an email change (app/lib/auth.server.ts): first to the current address, to
// approve the change, then to the new one, to confirm it. Capsomer's emailChange template; each
// link opens the site's confirm page, and sendEmail is given it to cut out of a logged send error.
export function emailChangeEmail(
  to: string,
  url: string,
  step: "current" | "new",
  newEmail: string | undefined,
  expiresIn: string,
  names: SiteNames,
): EmailContent {
  return renderEmail(emailChange, { brand: brandOf(names), to, url, step, newEmail, expiresIn });
}

// The mail to an address someone added to their record on /account: one link that confirms it, signed in as that person.
export function addressConfirmEmail(
  to: string,
  url: string,
  expiresIn: string,
  names: SiteNames,
): EmailContent {
  const brand = brandOf(names);
  return renderEmail(verification, {
    brand,
    to,
    url,
    expiresIn,
    copy: {
      subject: `Confirm this address for your ${brand.name} record`,
      intro: `Someone signed in to ${brand.name} added ${to} to their record. If it was you, confirm it here, signed in to the same account.`,
      ignore:
        "If this was not you, ignore this message. The address is not confirmed and nothing changes.",
    },
  });
}

// The branch's copy of a contact form message. The subject names no one: it is what a log line may show.
export function contactMessageEmail(input: {
  name: string;
  email: string;
  message: string;
}): EmailContent {
  return {
    subject: "New message from the contact form",
    text: [
      `From: ${input.name} <${input.email}>`,
      "",
      input.message,
      "",
      "Reply to this email to answer. It is also listed under Messages in the admin area.",
    ].join("\n"),
  };
}

function presentationLabel(value: "oral" | "poster"): string {
  return value === "oral" ? "Oral" : "Poster";
}

export function decisionEmail(input: {
  names: SiteNames;
  meetingName: string;
  /** The site's origin and the meeting's address, so the mail leads to the decision and, on an acceptance, to registering. */
  origin: string;
  meetingSlug: string;
  title: string;
  outcome: "accept" | "reject" | "revise";
  presentationType?: "oral" | "poster" | null;
  message?: string | null;
}): EmailContent {
  const meeting = input.meetingName;
  const title = richTextPlain(input.title).trim() || "your abstract";

  let lead: string;
  if (input.outcome === "accept") {
    lead = `Your abstract "${title}" has been accepted for ${meeting}.`;
  } else if (input.outcome === "reject") {
    lead = `After review, your abstract "${title}" was not accepted for ${meeting}.`;
  } else {
    lead = `The reviewers have asked for changes to your abstract "${title}" for ${meeting}.`;
  }

  const lines: string[] = [lead];
  if (input.outcome === "accept" && input.presentationType) {
    lines.push(`Presentation type: ${presentationLabel(input.presentationType)}.`);
  }
  const message = input.message ? richTextPlain(input.message).trim() : "";
  if (message) {
    lines.push("Message from the organizers:");
    lines.push(message);
  }
  // An acceptance leads to registering, and names where the decision is; any other leads to the decision.
  const mine = `${input.origin}/my/abstracts`;
  if (input.outcome === "accept") lines.push(`See the full decision on My Abstracts: ${mine}`);
  lines.push(input.names.orgName || input.names.shortName);

  return plainMail(
    `Decision on your abstract for ${meeting}`,
    lines,
    input.outcome === "accept"
      ? {
          label: `Register for ${meeting}`,
          url: `${input.origin}/meetings/${input.meetingSlug}/register`,
        }
      : { label: "See the full decision on My Abstracts", url: mine },
  );
}

// A chair's own words to a group (presenters who have not registered), with the one link the reader needs under them.
export function presenterReminderEmail(input: {
  meetingName: string;
  subject: string;
  message: string;
  registerUrl: string;
}): EmailContent {
  return plainMail(input.subject.trim(), [input.message], {
    label: `Register for ${input.meetingName}`,
    url: input.registerUrl,
  });
}

// An organizer's own words to the people registered: each line they typed is a paragraph, with the meeting's page under them.
export function announcementEmail(input: {
  meetingName: string;
  subject: string;
  message: string;
  meetingUrl: string;
}): EmailContent {
  return plainMail(input.subject.trim(), input.message.split(/[\r\n]+/), {
    label: input.meetingName,
    url: input.meetingUrl,
  });
}

// A presenter's day, time and room for each of their abstracts, from the published program, with the page that adds
// it to a calendar. One mail for a person with several abstracts.
export function presenterTimesEmail(input: {
  meetingName: string;
  note: string | null;
  items: Array<{ title: string; when: string; where: string; url: string }>;
  programUrl: string;
}): EmailContent {
  const one = input.items.length === 1 ? input.items[0] : null;
  return plainMail(
    `Your presentation time at ${input.meetingName}`,
    [
      input.note ?? "",
      `The program for ${input.meetingName} is out. Here is when and where you present:`,
      ...input.items.map(
        (item) =>
          `${richTextPlain(item.title).trim() || "Untitled abstract"}: ${[item.when, item.where]
            .filter((part) => part.length > 0)
            .join(", ")}.${one ? "" : ` ${item.url}`}`,
      ),
      "Each abstract's page has an Add to Calendar button.",
    ],
    one
      ? { label: "Open Your Abstract", url: one.url }
      : { label: "Open the Program", url: input.programUrl },
  );
}

// An author's drafts for a meeting that are not submitted: each by title, the deadline, then the way back to them.
export function draftReminderEmail(input: {
  meetingName: string;
  titles: string[];
  deadline: string | null;
  note?: string | null;
  url: string;
}): EmailContent {
  const count = input.titles.length;
  const one = count === 1;
  return plainMail(
    one
      ? `Your abstract draft for ${input.meetingName} is not submitted`
      : `Your ${count} abstract drafts for ${input.meetingName} are not submitted`,
    [
      input.note ?? "",
      `${input.meetingName}: ${one ? "your abstract draft is" : `your ${count} abstract drafts are`} saved but not submitted.`,
      ...input.titles.map((title) => `- ${richTextPlain(title).trim() || "Untitled abstract"}`),
      ...(input.deadline ? [`Submit by ${input.deadline}.`] : []),
    ],
    { label: one ? "Continue My Draft" : "Open My Abstracts", url: input.url },
  );
}

// What a reviewer or a judge still has open for a meeting: each abstract by title, then the page that lists them.
export function reviewReminderEmail(input: {
  meetingName: string;
  who: "reviewer" | "judge";
  titles: string[];
  due: string | null;
  note?: string | null;
  url: string;
}): EmailContent {
  const noun = input.who === "judge" ? "scores" : "reviews";
  const count = input.titles.length;
  const open = `${count} ${count === 1 ? noun.slice(0, -1) : noun} still open`;
  return plainMail(
    `${open} for ${input.meetingName}`,
    [
      input.note ?? "",
      `${input.meetingName}: you have ${open}.`,
      ...input.titles.map((title) => `- ${richTextPlain(title).trim() || "Untitled abstract"}`),
      ...(input.due ? [`Due ${input.due}.`] : []),
    ],
    { label: input.who === "judge" ? "Open My Judging" : "Open My Reviews", url: input.url },
  );
}
