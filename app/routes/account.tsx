import { SIGN_IN_PATH } from "@dustinedwards/site-runtime/sign-in-path";
import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { useEffect, useMemo, useState } from "react";
import { FormStatus, type ActionStatus } from "capsomer/react/form-status";
import { isAPIError } from "better-auth/api";
import {
  Form,
  redirect,
  useActionData,
  useFetcher,
  useNavigation,
  useRevalidator,
} from "react-router";
import { Link } from "capsomer/react/link";
import { Panel } from "capsomer/react/panel";
import { Banner } from "capsomer/react/banner";
import "~/styles/member.css";
import { ActivityRows, DeviceRows, PasskeyRows } from "~/components/account-lists";
import {
  FRESH_SECONDS,
  accountSessions,
  dismissPasskeyOffer,
  needsSecondPasskey,
  passkeyLastUsed,
  passkeyRows,
  revokeSessionById,
  securityHistory,
  sessionLookup,
  shouldOfferPasskey,
} from "@dustinedwards/site-runtime/sign-in";
import {
  canOfferPasskey,
  signInAgainIfStale,
  signalPasskeys,
  signalUnknownCredential,
} from "@dustinedwards/site-runtime/sign-in-client";
import type { Route } from "./+types/account";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getAuth } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { authClient } from "~/lib/auth-client.client";
import { DATE_TIME } from "~/lib/format";
import { formatDate } from "capsomer/behavior/time";
import { readForm } from "@dustinedwards/site-runtime/body";
import { useHydrated } from "capsomer/react/hooks";

export const handle = { hydrate: true };

const signInHref = (next: string) => `${SIGN_IN_PATH}?next=${encodeURIComponent(next)}`;

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Account"));
}

// A person's email address, passkeys, signed-in devices, recent security activity and the account itself. The email link and code land here
// with ?welcome=1: someone with no passkey who has not said "Not now" in 30 days is offered one, everyone else goes on home
// (site-runtime shouldOfferPasskey).
export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const auth = await getAuth(env);
  const { headers } = request;
  // site-runtime sessionLookup: with the request, so this session's last use and place move with it, and
  // asResponse: false, or Better Auth answers with a Response and the page reads everyone as signed out.
  const current = await auth.api.getSession(sessionLookup(request));
  if (!current) throw redirect(SIGN_IN_PATH);
  const passkeys = await auth.api.listPasskeys({ headers });
  const welcome = new URL(request.url).searchParams.has("welcome");
  if (welcome && !(await shouldOfferPasskey(env.DB, current.user.id, passkeys)))
    throw redirect("/");
  const credentialIds = new Map(passkeys.map((p) => [p.id, p.credentialID]));
  // Named by the person, else by the password manager or device that holds it, with when each last signed the
  // person in (from auth_events, site-runtime passkeyLastUsed).
  const rows = welcome
    ? []
    : passkeyRows(passkeys, await passkeyLastUsed(env.DB, current.user.id)).map((p) => ({
        ...p,
        credentialId: credentialIds.get(p.id) ?? "",
      }));
  return {
    welcome,
    userId: current.user.id,
    email: current.user.email,
    // Changing the email and deleting the account need a sign-in in the last FRESH_SECONDS (site-runtime ./sign-in).
    fresh: Date.now() - new Date(current.session.createdAt).getTime() < FRESH_SECONDS * 1000,
    deletionBlockers: welcome
      ? []
      : await getDataAccess(env).account.deletionBlockers(current.user.id),
    // The relying party the passkeys belong to, for telling the password manager one is gone.
    rpId: new URL(env.BETTER_AUTH_URL).hostname,
    passkeys: rows,
    // One passkey: the page suggests a second on another device (site-runtime needsSecondPasskey). Decided here,
    // so the browser never loads site-runtime ./sign-in.
    secondPasskey: needsSecondPasskey(rows),
    // Null when the sign-in is too old to list them (site-runtime ./sign-in, FRESH_SECONDS).
    sessions: welcome ? [] : await accountSessions(auth, request),
    // The last ten sign-ins and changes to how the person signs in (auth_events, site-runtime ./sign-in).
    history: welcome ? [] : await securityHistory(env.DB, current.user.id, 10),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext);
  const auth = await getAuth(env);
  const form = await readForm(request, 4 * 1024);
  if (form.get("intent") === "delete") return deleteAccount(auth, request);
  if (form.get("intent") === "not-now") {
    const current = await auth.api.getSession(sessionLookup(request));
    if (current) await dismissPasskeyOffer(env.DB, current.user.id, { request });
    throw redirect("/");
  }
  const id = String(form.get("session") ?? "");
  try {
    return { revoked: await revokeSessionById(auth, request, id) };
  } catch (error) {
    if (isAPIError(error) && error.body?.code === "SESSION_NOT_FRESH") return { revoked: false };
    throw error;
  }
}

// Through Better Auth's handler, for its limiter and origin check, as the sign-in form does. Better
// Auth refuses a sign-in older than FRESH_SECONDS (SESSION_EXPIRED), and app/lib/auth.server.ts an
// account that holds a Meeting role (ACCOUNT_HAS_ROLE). Meeting records stay. Deleted, the browser's cookies are
// cleared and the person lands on the sign-in page.
async function deleteAccount(auth: Awaited<ReturnType<typeof getAuth>>, request: Request) {
  const headers = new Headers({ "Content-Type": "application/json" });
  for (const name of ["cookie", "origin", "cf-connecting-ip", "user-agent"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const response = await auth.handler(
    new Request(new URL("/api/auth/delete-user", request.url), {
      method: "POST",
      headers,
      body: "{}",
    }),
  );
  if (response.ok) {
    const cleared = new Headers();
    for (const cookie of response.headers.getSetCookie()) cleared.append("Set-Cookie", cookie);
    throw redirect(`${SIGN_IN_PATH}?deleted=1`, { headers: cleared });
  }
  const { code } = (await response.json().catch(() => ({}))) as { code?: string };
  if (code === "SESSION_EXPIRED")
    return {
      deleteError: "Your sign-in is too old to delete the account. Sign in again, then try.",
    };
  if (code === "ACCOUNT_HAS_ROLE")
    return { deleteError: "Your account holds a role in a Meeting, so it was not deleted." };
  return { deleteError: "The account was not deleted. Try again." };
}

export default function Account({ loaderData }: Route.ComponentProps) {
  const {
    welcome,
    userId,
    email,
    fresh,
    deletionBlockers,
    rpId,
    passkeys,
    secondPasskey,
    sessions,
    history,
  } = loaderData;
  const revalidator = useRevalidator();
  const signOut = useFetcher<typeof action>();
  const deleted = useActionData<typeof action>();
  const deleting = useNavigation().formData?.get("intent") === "delete";
  // Results of the client-side actions, in a FormStatus that stays in the page: focus moves to it (the pressed button may be gone).
  const [passkeyStatus, setPasskeyStatus] = useState<ActionStatus | null>(null);
  const [deviceStatus, setDeviceStatus] = useState<ActionStatus | null>(null);
  const [emailStatus, setEmailStatus] = useState<ActionStatus | null>(null);
  const failed = signOut.data && "revoked" in signOut.data && !signOut.data.revoked;
  const devicesShown = useMemo(
    () =>
      deviceStatus ??
      (failed ? { ok: false, message: "That device was not signed out. Try again." } : null),
    [deviceStatus, failed],
  );
  const [busy, setBusy] = useState(false);
  // The email form saves through script; pressed before the page hydrates, the browser would send it as a
  // GET and put the new address in the URL, so its button waits.
  const hydrated = useHydrated();
  const [renaming, setRenaming] = useState<string | null>(null);
  // The offer shows only where this device can make a passkey (a platform authenticator); null until the browser says.
  const [offerable, setOfferable] = useState<boolean | null>(null);
  useEffect(() => {
    if (!welcome) return;
    void canOfferPasskey().then((can) => {
      if (can) setOfferable(true);
      else window.location.replace("/");
    });
  }, [welcome]);
  // Each time the passkey list loads, the password manager hears which passkeys the site still accepts and
  // the address they belong to (the WebAuthn Signal API, where the browser has it).
  const credentialKey = passkeys.map((p) => p.credentialId).join(" ");
  useEffect(() => {
    if (welcome) return;
    void signalPasskeys({
      user: userId,
      rpId,
      credentialIds: credentialKey ? credentialKey.split(" ") : [],
      name: email,
    });
  }, [welcome, userId, rpId, credentialKey, email]);

  // Better Auth mails the current address to approve, then the new one to confirm
  // (app/lib/auth.server.ts). An address already in use gets the same answer, so the
  // form never says whether someone has an account.
  async function changeEmail(form: HTMLFormElement) {
    const newEmail = String(new FormData(form).get("newEmail") ?? "").trim();
    setEmailStatus(null);
    if (newEmail.toLowerCase() === email.toLowerCase()) {
      setEmailStatus({ ok: false, message: "That is already your email address." });
      return;
    }
    const result = await authClient.changeEmail({ newEmail });
    // The sign-in got older than FRESH_SECONDS while the page was open: sign in again, then come back.
    if (signInAgainIfStale(result?.error, signInHref)) return;
    if (result?.error) {
      setEmailStatus({
        ok: false,
        message: "The change was not started. Check the address and try again.",
      });
      return;
    }
    form.reset();
    setEmailStatus({
      ok: true,
      message: `We sent an email to ${email}. Approve the change there within an hour, then confirm it from ${newEmail}.`,
    });
  }

  async function addPasskey() {
    setBusy(true);
    setPasskeyStatus(null);
    const result = await authClient.passkey.addPasskey();
    // A sign-in older than 10 minutes cannot add a passkey (site-runtime ./sign-in, FRESH_SECONDS):
    // sign in again, then come back here.
    if (signInAgainIfStale(result?.error, signInHref)) return;
    setBusy(false);
    if (result?.error) {
      setPasskeyStatus({ ok: false, message: "The passkey was not saved. Try again." });
      return;
    }
    if (welcome) window.location.assign("/");
    else void revalidator.revalidate();
  }

  async function removePasskey(id: string, credentialId: string) {
    const result = await authClient.passkey.deletePasskey({ id });
    // Removing a passkey needs a sign-in in the last FRESH_SECONDS, as adding one does.
    if (signInAgainIfStale(result?.error, signInHref)) return;
    if (result?.error) {
      setPasskeyStatus({ ok: false, message: "The passkey was not removed. Try again." });
      return;
    }
    // So the password manager stops offering it (the WebAuthn Signal API, where the browser has it).
    await signalUnknownCredential({ rpId, credentialId });
    setPasskeyStatus({ ok: true, message: "Passkey removed." });
    void revalidator.revalidate();
  }

  // Renaming needs no fresh sign-in (Better Auth's updatePasskey).
  async function renamePasskey(id: string, form: HTMLFormElement) {
    const name = String(new FormData(form).get("name") ?? "").trim();
    if (!name) return;
    const result = await authClient.passkey.updatePasskey({ id, name });
    if (result?.error) {
      setPasskeyStatus({ ok: false, message: "The passkey was not renamed. Try again." });
      return;
    }
    setRenaming(null);
    setPasskeyStatus({ ok: true, message: `Passkey renamed to ${name}.` });
    void revalidator.revalidate();
  }

  async function signOutOtherDevices() {
    const result = await authClient.revokeOtherSessions();
    setDeviceStatus(
      result?.error
        ? { ok: false, message: "The other devices were not signed out. Try again." }
        : { ok: true, message: "Signed out of all other devices." },
    );
    if (!result?.error) void revalidator.revalidate();
  }

  const addButton = (
    <button
      type="button"
      className="cap-btn"
      data-variant={passkeys.length > 0 && !welcome ? "secondary" : "primary"}
      disabled={busy}
      onClick={() => void addPasskey()}
    >
      {busy
        ? "Waiting for your device..."
        : passkeys.length > 0
          ? "Add another passkey"
          : "Create a passkey"}
    </button>
  );

  if (welcome) {
    return (
      <div className="member-card-page">
        <Stack gap={3}>
          <Title as="h1" size={2}>
            You are signed in
          </Title>
          {offerable ? (
            <p>
              Add a passkey to this device and skip the email next time. It takes a few seconds.
            </p>
          ) : null}
        </Stack>
        <FormStatus status={passkeyStatus} />
        {offerable ? (
          <Form method="post" className="cap-cluster">
            {addButton}
            <button
              type="submit"
              name="intent"
              value="not-now"
              className="cap-btn"
              data-variant="quiet"
            >
              Not now
            </button>
          </Form>
        ) : null}
      </div>
    );
  }

  const when = (value: string | Date) => formatDate(new Date(value), DATE_TIME);

  return (
    <div className="member-page">
      <div className="member-head">
        <Title as="h1" size={2}>
          Your account
        </Title>
        <p>
          Signed in as <strong>{email}</strong>. Your abstracts are under{" "}
          <Link to="/my/abstracts">My abstracts</Link>.
        </p>
      </div>

      <Panel title="Email address">
        <Stack gap={4}>
          <Text size="small" tone="muted">
            Sign-in links go to this address. Changing it signs out your other devices.
          </Text>
          {!fresh ? (
            <p>
              <Link to={`${SIGN_IN_PATH}?next=/account`}>Sign in again to change your email</Link>
            </p>
          ) : (
            <Stack
              as="form"
              onSubmit={(event) => {
                event.preventDefault();
                void changeEmail(event.currentTarget);
              }}
              gap={4}
            >
              <div className="cap-field">
                <label htmlFor="newEmail" className="cap-field-label">
                  New email address
                </label>
                <input
                  id="newEmail"
                  name="newEmail"
                  type="email"
                  autoComplete="email"
                  required
                  aria-invalid={emailStatus && !emailStatus.ok ? true : undefined}
                  className="cap-input"
                />
              </div>
              <FormStatus status={emailStatus} />
              <div>
                <button type="submit" className="cap-btn" disabled={!hydrated}>
                  Change email
                </button>
              </div>
            </Stack>
          )}
        </Stack>
      </Panel>

      <Panel title="Passkeys" count={passkeys.length || undefined}>
        <Stack gap={4}>
          <Text size="small" tone="muted">
            A passkey signs you in with your fingerprint, face or device PIN, with no email.
          </Text>
          {passkeys.length === 0 ? (
            <p>You have no passkeys yet.</p>
          ) : (
            <PasskeyRows
              passkeys={passkeys}
              renaming={renaming}
              setRenaming={setRenaming}
              rename={renamePasskey}
              remove={removePasskey}
              when={when}
            />
          )}
          {secondPasskey ? (
            <Banner tone="info">
              You have one passkey. Add another on a second device, such as your phone or a security
              key, so you can still sign in if you lose this one.
            </Banner>
          ) : null}
          <FormStatus status={passkeyStatus} />
          <div>{addButton}</div>
        </Stack>
      </Panel>

      <Panel title="Signed-in devices" count={sessions?.length}>
        <Stack gap={4}>
          {sessions === null ? (
            <p>
              <Link to={`${SIGN_IN_PATH}?next=/account`}>Sign in again to see your devices</Link>
            </p>
          ) : (
            <>
              <DeviceRows
                sessions={sessions}
                signOut={(id) => void signOut.submit({ session: id }, { method: "post" })}
                when={when}
              />
              {sessions.length > 1 ? (
                <div>
                  <button
                    type="button"
                    className="cap-btn"
                    onClick={() => void signOutOtherDevices()}
                  >
                    Sign out of all other devices
                  </button>
                </div>
              ) : null}
            </>
          )}
          <FormStatus status={devicesShown} />
        </Stack>
      </Panel>

      <Panel title="Recent security activity">
        <Stack gap={4}>
          <Text size="small" tone="muted">
            If you do not recognize one, sign out of that device.
          </Text>
          {history.length === 0 ? (
            <p>Nothing yet.</p>
          ) : (
            <ActivityRows history={history} when={when} />
          )}
        </Stack>
      </Panel>

      <Panel title="Delete your account">
        <Stack gap={4}>
          {deletionBlockers.length > 0 ? (
            <p>
              Your account holds a role in a Meeting (admin, chair or reviewer).{" "}
              <Link to="/contact">Contact the branch</Link> to hand it over, then you can delete
              your account here.
            </p>
          ) : (
            <p>
              This deletes your account, its passkeys and its signed-in devices, and removes your
              email and name from it. It cannot be undone. Your abstracts and reviews stay in the
              Meeting archive, with author names as you submitted them, no longer connected to an
              account. You can make a new account later with any email address.
            </p>
          )}
          {deletionBlockers.length > 0 ? null : !fresh ? (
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
              {deleted && "deleteError" in deleted ? (
                <p role="alert" className="cap-field-error">
                  {deleted.deleteError}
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
    </div>
  );
}
