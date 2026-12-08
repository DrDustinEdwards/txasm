import { SIGN_IN_PATH } from "@dustinedwards/site-runtime/sign-in-path";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Link } from "capsomer/react/link";
import { Panel } from "capsomer/react/panel";
import { Form } from "react-router";

// The account page's name form and its delete panel, apart from the sign-in panels around them.

/** The name the person goes by: on their registrations, abstracts and the mail we send. Saved by the page's action. */
export function NamePanel({
  name,
  note,
  busy,
}: {
  name: string;
  note: { ok: boolean; text: string } | null;
  busy: boolean;
}) {
  return (
    <Panel title="Your name">
      <Stack as={Form} method="post" gap={4}>
        <input type="hidden" name="intent" value="name" />
        <div className="cap-field">
          <label htmlFor="account-name" className="cap-field-label">
            Name
          </label>
          <input
            id="account-name"
            name="name"
            type="text"
            autoComplete="name"
            maxLength={80}
            required
            defaultValue={name}
            aria-describedby="account-name-help"
            className="cap-input"
          />
          <p id="account-name-help" className="cap-field-help">
            Used to fill in the registration and abstract forms for you. It does not change names
            already printed on an abstract or a registration.
          </p>
          {note ? (
            <p
              role={note.ok ? "status" : "alert"}
              className={note.ok ? undefined : "cap-field-error"}
            >
              {note.text}
            </p>
          ) : null}
        </div>
        <div>
          <button type="submit" className="cap-btn" disabled={busy}>
            Save name
          </button>
        </div>
      </Stack>
    </Panel>
  );
}

/** What deleting the account removes and what stays, said exactly, and the form that does it. */
export function DeletePanel({
  blocked,
  fresh,
  error,
  deleting,
}: {
  blocked: boolean;
  fresh: boolean;
  error: string | null;
  deleting: boolean;
}) {
  return (
    <Panel title="Delete your account">
      <Stack gap={4}>
        {blocked ? (
          <p>
            Your account holds a role in a meeting (admin, chair, reviewer or judge).{" "}
            <Link to="/contact">Contact the branch</Link> to hand it over, then you can delete your
            account here.
          </p>
        ) : (
          <Stack gap={3}>
            <p>
              This deletes your sign-in: your account, its passkeys and signed-in devices, and the
              email address and name on the account. It cannot be undone.
            </p>
            <Text size="small">
              What stays, because it belongs to the meetings and their archive: your abstracts and
              their author names as you typed them, your reviews and scores, and your registrations
              (name, email, institution, the type and what was paid). A registration loses its
              dietary needs, access needs and emergency contact. Your membership record and your
              entry on the People list stay too, and keep your name; the email address on them is
              removed unless you are named on a public page.
            </Text>
            <Text size="small">
              To have any of that erased as well, <Link to="/contact">contact the branch</Link>{" "}
              before you delete your account, and say which meeting and what you want removed.
            </Text>
          </Stack>
        )}
        {blocked ? null : !fresh ? (
          <p>
            <Link to={`${SIGN_IN_PATH}?next=/account`}>Sign in again to delete your account</Link>
          </p>
        ) : (
          <Stack as={Form} method="post" gap={4}>
            <input type="hidden" name="intent" value="delete" />
            <label className="cap-check">
              <input type="checkbox" name="confirm" required />I understand my account is deleted
              for good
            </label>
            {error ? (
              <p role="alert" className="cap-field-error">
                {error}
              </p>
            ) : null}
            <div>
              <button type="submit" className="cap-btn" data-variant="danger" disabled={deleting}>
                {deleting ? "Deleting..." : "Delete my account"}
              </button>
            </div>
          </Stack>
        )}
      </Stack>
    </Panel>
  );
}
