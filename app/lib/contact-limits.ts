import { isEmail } from "@dustinedwards/site-runtime/email";

// The contact form's limits, shared by the page, the form's handler and the data layer (no server code here).
export const CONTACT_NAME_MAX = 200;
export const CONTACT_MESSAGE_MAX = 4000;
// The name of the field real visitors never see.
export const HONEYPOT = "company_site";

/**
 * Which field the form's first refusal is about, in the order the checks run (data-access/contact.ts), so the page can
 * mark that field invalid next to the message (WCAG 3.3.1). Null when the values pass.
 */
export function contactInvalidField(values: {
  name: string;
  email: string;
  message: string;
}): "name" | "email" | "message" | null {
  const name = values.name.trim();
  if (!name || name.length > CONTACT_NAME_MAX) return "name";
  if (!isEmail(values.email.trim())) return "email";
  const message = values.message.trim();
  if (!message || message.length > CONTACT_MESSAGE_MAX) return "message";
  return null;
}
