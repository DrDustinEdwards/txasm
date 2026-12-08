import { logEvent } from "@dustinedwards/site-runtime/log";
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

export const CONTACT_FORM_BYTES = 32 * 1024;
// A bot that fills the honeypot gets the same thanks and nothing is kept. Five messages an hour from one address (an IPv6 one by its /64).
const RATE_RULES = [{ limit: 5, windowSeconds: 60 * 60 }];

type Values = { name: string; email: string; message: string };
export type ContactOutcome =
  | { status: 200; body: { sent: true } }
  | { status: 400; body: { fieldErrors: FieldError[]; values: Values } }
  | { status: 400 | 429; body: { error: string; values: Values } };

/**
 * What the contact form does with a post: the honeypot, the checks, the per-visitor limit, Turnstile (required when
 * its keys are set), then the message is stored and the branch told. Nothing the visitor wrote reaches a log.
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

  const verdict = await limit(env.RATE_LIMITER, ipKey("contact", request).key, RATE_RULES, {
    onUnavailable: "allow",
  });
  if (verdict.status === "limited") {
    return {
      status: 429,
      body: { error: "Too many messages from this connection. Try again later.", values },
    };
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

  // A cap for everyone together (counted once Turnstile has passed), so a botnet cannot fill the messages list however many addresses it has.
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
    if (to) await sendEmail(env, { to, replyTo: fields.email, ...contactMessageEmail(fields) });
  } catch {
    logEvent("contact_notify_failed", {}, { level: "error" });
  }
  return { status: 200, body: { sent: true } };
}
