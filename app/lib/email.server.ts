// The site's mail: the templates below, sent by site-runtime's ./email over Cloudflare Email Service's send_email
// binding (env.SEND_EMAIL). Server-only; it reads env but not the schema or the Drizzle client, so it stays outside the
// data boundary.
//
// Dormant until cutover: the binding is commented out in wrangler.jsonc and EMAIL_ENABLED defaults off, so sendEmail
// hands ./email no binding and the send comes back not_configured, logged without its body. Turning it on later is a
// config change (uncomment the binding, set EMAIL_ENABLED), not a code change.

import { escapeHtml } from "@dustinedwards/site-runtime/html";
import { type Mail, type SendOutcome, sendEmail as send } from "@dustinedwards/site-runtime/email";
import { SIGN_IN_EXPIRES_IN_WORDS, type NoticeDetail } from "@dustinedwards/site-runtime/sign-in";
import { emailChange, magicLink, renderEmail, securityNotice, verification } from "capsomer/email";
import { richTextPlain } from "capsomer/behavior/rich-text-field";

// The email config, read off env without the generated type: SEND_EMAIL is not in it while the binding is commented out.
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
  message: Omit<Mail, "from">,
  options: { secrets?: readonly string[]; names?: SiteNames } = {},
): Promise<SendOutcome> {
  const e = env as unknown as EmailEnv;
  const on = emailEnabled(env);
  const from = {
    email: e.EMAIL_FROM ?? "",
    name: options.names?.shortName || options.names?.orgName || e.EMAIL_FROM_NAME?.trim() || "",
  };
  return send(on ? e.SEND_EMAIL : undefined, { ...message, from }, options);
}

// Template builders. Pure functions returning EmailContent. Plain professional
// copy, no secrets. Plain-text fields that may carry stored HTML are stripped
// with richTextPlain.

function htmlParagraphs(lines: string[]): string {
  return lines
    .filter((line) => line.length > 0)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("");
}

// The site's name and colors on Capsomer's mail templates.
const brandOf = (names: SiteNames) =>
  ({ name: names.shortName || names.orgName, family: "navy" }) as const;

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
  lines.push(`See the full decision on My Abstracts: ${input.origin}/my/abstracts`);
  if (input.outcome === "accept") {
    lines.push(`Register for ${meeting}: ${input.origin}/meetings/${input.meetingSlug}/register`);
  }
  lines.push(input.names.orgName || input.names.shortName);

  return {
    subject: `Decision on your abstract for ${meeting}`,
    text: lines.join("\n\n"),
    html: htmlParagraphs(lines),
  };
}

// A chair's own words to a group (presenters who have not registered), with the one link the reader needs under them.
export function presenterReminderEmail(input: {
  meetingName: string;
  subject: string;
  message: string;
  registerUrl: string;
}): EmailContent {
  const lines = [input.message.trim(), `Register for ${input.meetingName}: ${input.registerUrl}`];
  return {
    subject: input.subject.trim(),
    text: lines.join("\n\n"),
    html: htmlParagraphs(lines),
  };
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
  const lines = [
    input.note?.trim() ?? "",
    `${input.meetingName}: you have ${count} ${count === 1 ? noun.slice(0, -1) : noun} still open.`,
    ...input.titles.map((title) => `- ${richTextPlain(title).trim() || "Untitled abstract"}`),
    ...(input.due ? [`Due ${input.due}.`] : []),
    input.url,
  ].filter((line) => line.length > 0);
  return {
    subject: `${count} ${count === 1 ? noun.slice(0, -1) : noun} still open for ${input.meetingName}`,
    text: lines.join("\n"),
    html: htmlParagraphs(lines),
  };
}
