import { useMemo } from "react";
import { Form } from "react-router";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Panel } from "capsomer/react/panel";
import { Pill } from "capsomer/react/status";
import { Link } from "capsomer/react/link";
import { TextField } from "capsomer/react/field";
import { FormStatus } from "capsomer/react/form-status";
import { EMAIL_SOURCE_LABELS } from "~/lib/vocab";
import type { AddressResult } from "~/lib/account-addresses.server";
import "~/styles/member.css";

interface Address {
  id: string;
  email: string;
  source: keyof typeof EMAIL_SOURCE_LABELS;
  verified: boolean;
  signIn: boolean;
  preferred: boolean;
}

/**
 * The addresses on the signed-in person's record (the one record their public page, officers, awards and abstracts are
 * linked to). Imported contact addresses are listed and labeled; one becomes theirs when they confirm it. A person with
 * no record yet sees only the form: the first address added makes the record from the account's name.
 */
export function AddressesPanel({
  addresses,
  result,
  busy,
}: {
  addresses: Address[];
  result: AddressResult | null;
  busy: boolean;
}) {
  const status = useMemo(
    () => (result ? { ok: result.ok, message: result.message } : null),
    [result],
  );
  return (
    <Panel title="Email Addresses on Your Record" count={addresses.length || undefined}>
      <Stack gap={4}>
        {addresses.length > 0 ? (
          <ul className="member-rows" aria-label="Email addresses on your record">
            {addresses.map((a) => (
              <li key={a.id}>
                <div className="member-row-main">
                  <strong>{a.email}</strong>
                  <Text size="small" tone="muted">
                    {a.signIn
                      ? "You sign in with this address. "
                      : `${EMAIL_SOURCE_LABELS[a.source]}. `}
                    {a.verified ? "" : "Not confirmed yet. "}
                  </Text>
                  {a.preferred ? <Pill tone="ok">Preferred</Pill> : null}
                </div>
                <Form method="post" className="member-row-side">
                  <input type="hidden" name="addressId" value={a.id} />
                  {a.verified && !a.preferred ? (
                    <button
                      type="submit"
                      name="intent"
                      value="address-prefer"
                      className="cap-btn"
                      data-variant="quiet"
                      aria-label={`Make ${a.email} the preferred address`}
                      disabled={busy}
                    >
                      Make preferred
                    </button>
                  ) : null}
                  {a.signIn ? null : (
                    <button
                      type="submit"
                      name="intent"
                      value="address-remove"
                      className="cap-btn"
                      data-variant="quiet"
                      aria-label={`Remove ${a.email}`}
                      disabled={busy}
                    >
                      Remove
                    </button>
                  )}
                </Form>
              </li>
            ))}
          </ul>
        ) : null}
        <Stack as={Form} method="post" gap={3}>
          <input type="hidden" name="intent" value="address-add" />
          <TextField
            id="address-add"
            name="email"
            label="Add an email address"
            type="email"
            autoComplete="off"
            required
            help="We email a link to it. It joins your record when you open the link signed in to this account."
          />
          <FormStatus status={status} />
          <div>
            <button type="submit" className="cap-btn" disabled={busy}>
              Add address
            </button>
          </div>
        </Stack>
        <Text size="small" tone="muted">
          Addresses are never shown on a public page. What is linked to your record is on{" "}
          <Link to="/my/record">My Record</Link>.
        </Text>
      </Stack>
    </Panel>
  );
}
