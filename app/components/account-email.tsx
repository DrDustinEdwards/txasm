import { useState } from "react";
import { SIGN_IN_PATH, signInHref } from "@dustinedwards/site-runtime/sign-in-path";
import { signInAgainIfStale } from "@dustinedwards/site-runtime/sign-in-client";
import { Stack } from "capsomer/react/stack";
import { Link } from "capsomer/react/link";
import { Panel } from "capsomer/react/panel";
import { TextField } from "capsomer/react/field";
import { FormStatus, type ActionStatus } from "capsomer/react/form-status";
import { useHydrated } from "capsomer/react/hooks";
import { authClient } from "~/lib/auth-client.client";
import { EMAIL_CHANGE_EXPIRES_IN_WORDS } from "~/lib/vocab";

/**
 * The email form. Better Auth mails the current address to approve, then the new one to confirm (app/lib/auth.server.ts).
 * An address already in use gets the same answer, so the form never says whether someone has an account. A refusal is
 * the field's own error (marked invalid, described by the message, focus on the field); the result is a FormStatus.
 */
export function EmailPanel({
  email,
  fresh,
  emailOn,
}: {
  email: string;
  fresh: boolean;
  emailOn: boolean;
}) {
  const [result, setResult] = useState<ActionStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The form saves through script; pressed before the page hydrates, the browser would send it as a GET and put the
  // new address in the URL, so its button waits.
  const hydrated = useHydrated();

  async function change(form: HTMLFormElement) {
    const newEmail = String(new FormData(form).get("newEmail") ?? "").trim();
    const input = form.elements.namedItem("newEmail") as HTMLInputElement;
    const refuse = (message: string) => {
      setResult(null);
      setError(message);
      input.focus();
    };
    setError(null);
    setResult(null);
    if (newEmail.toLowerCase() === email.toLowerCase()) {
      refuse("That is already your email address.");
      return;
    }
    // A rejected call (offline, say) reads as a refusal, not as silence.
    const answer = await authClient.changeEmail({ newEmail }).catch(() => null);
    // The sign-in got older than FRESH_SECONDS while the page was open: sign in again, then come back.
    if (signInAgainIfStale(answer?.error, signInHref)) return;
    if (!answer || answer.error) {
      refuse("The change was not started. Check the address and try again.");
      return;
    }
    form.reset();
    setResult({
      ok: true,
      message: `We sent an email to ${email}. Approve the change there within ${EMAIL_CHANGE_EXPIRES_IN_WORDS}, then confirm it from ${newEmail}.`,
    });
  }

  return (
    <Panel title="Email Address">
      <Stack gap={4}>
        {!emailOn ? (
          <p>{`${email}. The address cannot be changed until the site sends email.`}</p>
        ) : !fresh ? (
          <p>
            <Link to={`${SIGN_IN_PATH}?next=/account`}>Sign in again to change your email</Link>
          </p>
        ) : (
          <Stack
            as="form"
            onSubmit={(event) => {
              event.preventDefault();
              void change(event.currentTarget);
            }}
            gap={4}
          >
            <TextField
              id="newEmail"
              name="newEmail"
              label="New email address"
              type="email"
              autoComplete="email"
              required
              help="Changing it signs out your other devices."
              error={error ?? undefined}
            />
            <FormStatus status={result} />
            <div>
              <button type="submit" className="cap-btn" disabled={!hydrated}>
                Change email
              </button>
            </div>
          </Stack>
        )}
      </Stack>
    </Panel>
  );
}
