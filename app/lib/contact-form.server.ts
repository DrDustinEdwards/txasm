import { rateLimiterOf } from "./bindings.server";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { sha256Hex } from "@dustinedwards/site-runtime/encoding";
import { ipKey, limit } from "@dustinedwards/site-runtime/rate-limit";
import { signInMethods } from "@dustinedwards/site-runtime/sign-in";
import { verifyTurnstile } from "@dustinedwards/site-runtime/turnstile";
import { overLimit, RATES } from "./rate-limits.server";
import { HONEYPOT } from "./contact-limits";
import { getDataAccess } from "./data-access";
import { checkContactMessage } from "./data-access/contact";
import { FieldErrors, ValidationError } from "./data-access/core";
import type { FieldError } from "./field-errors";
import { contactMessageEmail, sendEmail } from "./email.server";
import { siteNames } from "./site-names.server";

export const CONTACT_FORM_BYTES = 32 * 1024;
// A bot that fills the honeypot gets the same thanks and nothing is kept. Per network (an IPv6 one by its /64): five
// messages an hour and twenty a day. Per sender address: five a day. Both are counted before the cap for everyone
// together, so one sender is stopped by their own limit and never uses up what is left for everyone else.
const NETWORK_RULES = [
  { limit: 5, windowSeconds: 60 * 60 },
  { limit: 20, windowSeconds: 24 * 60 * 60 },
];
const ADDRESS_RULES = [{ limit: 5, windowSeconds: 24 * 60 * 60 }];

// The sender's address as the limiter's key: a digest, so the counter never holds the address itself.
async function addressKey(email: string): Promise<string> {
  return `contact-email:${await sha256Hex(email.trim().toLowerCase())}`;
}

type Values = { name: string; email: string; message: string };
export type ContactOutcome =
  | { status: 200; body: { sent: true } }
  | { status: 400; body: { fieldErrors: FieldError[]; values: Values } }
  | { status: 400 | 429; body: { error: string; values: Values } };

/**
 * What the contact form does with a post: the honeypot, the checks, Turnstile (required when its keys are set), the
 * per-visitor limits, then the message is stored and the branch told. Nothing the visitor wrote reaches a log.
 */
export async function submitContactForm(
  env: Env,
  request: Request,
  form: FormData,
  options: { fetch?: typeof fetch } = {},
): Promise<ContactOutcome> {
  if (String(form.get(HONEYPOT) ?? "") !== "") return { status: 200, body: { sent: true } };

  const values = {
    name: String(form.get("name") ?? ""),
    email: String(form.get("email") ?? ""),
    message: String(form.get("message") ?? ""),
  };
  let fields;
  try {
    fields = checkContactMessage(values);
  } catch (error) {
    if (error instanceof FieldErrors) {
      return { status: 400, body: { fieldErrors: error.fields, values } };
    }
    if (!(error instanceof ValidationError)) throw error;
    return { status: 400, body: { error: error.message, values } };
  }

  if (signInMethods(env).turnstileSiteKey) {
    const check = await verifyTurnstile(
      String(form.get("cf-turnstile-response") ?? ""),
      env.TURNSTILE_SECRET_KEY,
      {
        remoteIp: request.headers.get("CF-Connecting-IP"),
        hostname: new URL(env.BETTER_AUTH_URL).hostname,
        fetch: options.fetch,
      },
    );
    if (!check.ok) {
      return { status: 400, body: { error: "The check did not pass. Try again.", values } };
    }
  }

  const verdict = await limit(rateLimiterOf(env), ipKey("contact", request).key, NETWORK_RULES, {
    onUnavailable: "allow",
  });
  if (verdict.status === "limited") {
    return {
      status: 429,
      body: { error: "Too many messages from this connection. Try again later.", values },
    };
  }
  const sender = await limit(rateLimiterOf(env), await addressKey(fields.email), ADDRESS_RULES, {
    onUnavailable: "allow",
  });
  if (sender.status === "limited") {
    return {
      status: 429,
      body: { error: "Too many messages from this address today. Try again tomorrow.", values },
    };
  }

  // A cap for everyone together, counted only once Turnstile and the sender's own limits have passed, so a flood of
  // many addresses cannot fill the messages list. Normal use is a few messages a day, far under it.
  if (await overLimit(env, "contact-day:all", RATES.contactDay)) {
    return {
      status: 429,
      body: { error: "The contact form is busy today. Try again tomorrow.", values },
    };
  }

  const da = getDataAccess(env);
  await da.contactMessages.submit(fields);
  // The message is kept: telling the branch is best effort, and a failure here must not turn it into an error page.
  try {
    const to = (await da.settings.get()).contactEmail;
    if (to) {
      await sendEmail(
        env,
        { to, replyTo: fields.email, ...contactMessageEmail(fields) },
        { names: await siteNames(env) },
      );
    }
  } catch {
    logEvent("contact_notify_failed", {}, { level: "error" });
  }
  return { status: 200, body: { sent: true } };
}
