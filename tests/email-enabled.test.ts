import { test } from "node:test";
import assert from "node:assert/strict";
import { emailEnabled } from "../app/lib/email.server";

// The sign-in page offers an email link only when mail can really go out (EMAIL_ENABLED on and the send_email binding).
const env = (vars: Record<string, unknown>) => vars as unknown as Env;
const binding = { send: async () => ({}) };

test("mail is enabled only with the flag on and the binding present", () => {
  assert.equal(emailEnabled(env({ EMAIL_ENABLED: "false", SEND_EMAIL: binding })), false);
  assert.equal(emailEnabled(env({ EMAIL_ENABLED: "true" })), false);
  assert.equal(emailEnabled(env({})), false);
  assert.equal(emailEnabled(env({ EMAIL_ENABLED: " True ", SEND_EMAIL: binding })), true);
  assert.equal(emailEnabled(env({ EMAIL_ENABLED: "1", SEND_EMAIL: binding })), true);
});
