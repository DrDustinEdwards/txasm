import { SIGN_IN_PATH, signInHref } from "@dustinedwards/site-runtime/sign-in-path";
import { Stack } from "capsomer/react/stack";
import { Title } from "capsomer/react/text";
import { useEffect, useMemo, useState } from "react";
import { FormStatus, type ActionStatus } from "capsomer/react/form-status";
import { isAPIError } from "better-auth/api";
import {
  data,
  Form,
  redirect,
  useActionData,
  useFetcher,
  useNavigation,
  useRevalidator,
} from "react-router";
import { Link } from "capsomer/react/link";
import { Panel } from "capsomer/react/panel";
import "~/styles/member.css";
import { ActivityRows, DeviceRows, PasskeyRows } from "~/components/account-lists";
import { DeletePanel, NamePanel } from "~/components/account-forms";
import { AddressesPanel } from "~/components/account-addresses";
import { addressAction } from "~/lib/account-addresses.server";
import { EmailPanel } from "~/components/account-email";
import { FormErrors } from "~/components/form-errors";
import { fieldErrorsOf } from "~/lib/field-errors";
import {
  FRESH_SECONDS,
  accountSessions,
  dismissPasskeyOffer,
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
import { getAuth, requireUser } from "~/lib/auth.server";
import { emailEnabled } from "~/lib/email.server";
import { deleteThroughAuth, saveName } from "~/lib/account-actions.server";
import { getDataAccess } from "~/lib/data-access";
import { authClient } from "~/lib/auth-client.client";
import { DATE_TIME } from "~/lib/format";
import { formatDate } from "capsomer/behavior/time";
import { readForm } from "@dustinedwards/site-runtime/body";

export const handle = { hydrate: true };

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Account"));
}

// A person's email address, passkeys, signed-in devices, recent security activity and the account itself. The email link and code land here
// with ?welcome=1: someone with no passkey who has not said "Not now" in 30 days is offered one, everyone else goes on home
// (site-runtime shouldOfferPasskey).
export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const auth = await getAuth(env);
  // A signed-out visitor goes to sign-in and back, as on every private page.
  await requireUser(request);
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
    name: current.user.name ?? "",
    // Changing the email and deleting the account need a sign-in in the last FRESH_SECONDS (site-runtime ./sign-in).
    fresh: Date.now() - new Date(current.session.createdAt).getTime() < FRESH_SECONDS * 1000,
    // A change of address is finished from two emails, so it cannot start while mail is off.
    emailOn: emailEnabled(env),
    deletionBlockers: welcome
      ? []
      : await getDataAccess(env).account.deletionBlockers(current.user.id),
    // The addresses on the person's record; null before they have one.
    addresses: welcome
      ? null
      : await getDataAccess(env).people.addressesFor({
          id: current.user.id,
          email: current.user.email,
          name: current.user.name ?? null,
        }),
    // The relying party the passkeys belong to, for telling the password manager one is gone.
    rpId: new URL(env.BETTER_AUTH_URL).hostname,
    passkeys: rows,
    // Null when the sign-in is too old to list them (site-runtime ./sign-in, FRESH_SECONDS).
    sessions: welcome ? [] : await accountSessions(auth, request),
    // The last ten sign-ins and changes to how the person signs in (auth_events, site-runtime ./sign-in).
    history: welcome ? [] : await securityHistory(env.DB, current.user.id, 10),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext);
  // A sign-in that ended while the page was open goes to sign-in and back, whatever was asked.
  const user = await requireUser(request);
  const auth = await getAuth(env);
  const form = await readForm(request, 4 * 1024);
  if (form.get("intent") === "delete") return deleteThroughAuth(auth, request);
  if (form.get("intent") === "name") {
    return saveName(auth, request, String(form.get("name") ?? ""), (name) =>
      getDataAccess(env).people.rename(user, name),
    );
  }
  if (String(form.get("intent")).startsWith("address-")) return addressAction(env, user, form);
  if (form.get("intent") === "not-now") {
    await dismissPasskeyOffer(env.DB, user.id, { request });
    throw redirect("/");
  }
  if (form.get("intent") !== "revoke") return data({ error: "Unknown action." }, { status: 400 });
  const id = String(form.get("session") ?? "");
  try {
    return { revoked: await revokeSessionById(auth, request, id) };
  } catch (error) {
    if (isAPIError(error) && error.body?.code === "SESSION_NOT_FRESH") return { revoked: false };
    throw error;
  }
}

export default function Account({ loaderData }: Route.ComponentProps) {
  const {
    welcome,
    userId,
    email,
    name,
    fresh,
    emailOn,
    deletionBlockers,
    addresses,
    rpId,
    passkeys,
    sessions,
    history,
  } = loaderData;
  const revalidator = useRevalidator();
  const signOut = useFetcher<typeof action>();
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const deleting = navigation.formData?.get("intent") === "delete";
  const nameErrors = fieldErrorsOf(result);
  // Results of the client-side actions, in a FormStatus that stays in the page: focus moves to it (the pressed button may be gone).
  const [passkeyStatus, setPasskeyStatus] = useState<ActionStatus | null>(null);
  const [deviceStatus, setDeviceStatus] = useState<ActionStatus | null>(null);
  const failed = signOut.data && "revoked" in signOut.data && !signOut.data.revoked;
  const devicesShown = useMemo(
    () =>
      deviceStatus ??
      (failed ? { ok: false, message: "That device was not signed out. Try again." } : null),
    [deviceStatus, failed],
  );
  const [busy, setBusy] = useState(false);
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

  async function addPasskey() {
    setBusy(true);
    setPasskeyStatus(null);
    // A rejected call (offline, say) reads as the error branch, so the button never stays waiting.
    const result = await authClient.passkey.addPasskey().catch(() => null);
    // A sign-in older than 10 minutes cannot add a passkey (site-runtime ./sign-in, FRESH_SECONDS):
    // sign in again, then come back here.
    if (signInAgainIfStale(result?.error, signInHref)) return;
    setBusy(false);
    if (!result || result.error) {
      setPasskeyStatus({ ok: false, message: "The passkey was not saved. Try again." });
      return;
    }
    if (welcome) window.location.assign("/");
    else void revalidator.revalidate();
  }

  async function removePasskey(id: string, credentialId: string) {
    const result = await authClient.passkey.deletePasskey({ id }).catch(() => null);
    // Removing a passkey needs a sign-in in the last FRESH_SECONDS, as adding one does.
    if (signInAgainIfStale(result?.error, signInHref)) return;
    if (!result || result.error) {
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
    const result = await authClient.passkey.updatePasskey({ id, name }).catch(() => null);
    if (!result || result.error) {
      setPasskeyStatus({ ok: false, message: "The passkey was not renamed. Try again." });
      return;
    }
    setRenaming(null);
    setPasskeyStatus({ ok: true, message: `Passkey renamed to ${name}.` });
    void revalidator.revalidate();
  }

  async function signOutOtherDevices() {
    const result = await authClient.revokeOtherSessions().catch(() => null);
    const done = !!result && !result.error;
    setDeviceStatus(
      done
        ? { ok: true, message: "Signed out of all other devices." }
        : { ok: false, message: "The other devices were not signed out. Try again." },
    );
    if (done) void revalidator.revalidate();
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
            You Are Signed In
          </Title>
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
          Your Account
        </Title>
        <p>
          Signed in as <strong>{email}</strong>
        </p>
      </div>

      <FormErrors errors={nameErrors} post={result} />
      <NamePanel
        name={name}
        error={nameErrors[0]?.text}
        saved={result && "nameSaved" in result ? result.nameSaved : null}
      />

      <EmailPanel email={email} fresh={fresh} emailOn={emailOn} />

      <AddressesPanel
        addresses={addresses?.addresses ?? []}
        result={result && "addressResult" in result ? result.addressResult : null}
      />

      <Panel title="Passkeys" count={passkeys.length || undefined}>
        <Stack gap={4}>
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
          <FormStatus status={passkeyStatus} />
          <div>{addButton}</div>
        </Stack>
      </Panel>

      <Panel title="Signed-In Devices" count={sessions?.length}>
        <Stack gap={4}>
          {sessions === null ? (
            <p>
              <Link to={`${SIGN_IN_PATH}?next=/account`}>Sign in again to see your devices</Link>
            </p>
          ) : (
            <>
              <DeviceRows
                sessions={sessions}
                signOut={(id) => {
                  // An earlier "signed out of all" would otherwise stand over this one's failure.
                  setDeviceStatus(null);
                  void signOut.submit({ intent: "revoke", session: id }, { method: "post" });
                }}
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

      <Panel title="Recent Security Activity">
        <Stack gap={4}>
          {history.length === 0 ? (
            <p>Nothing yet.</p>
          ) : (
            <ActivityRows history={history} when={when} />
          )}
        </Stack>
      </Panel>

      <DeletePanel
        blocked={deletionBlockers.length > 0}
        fresh={fresh}
        error={result && "deleteError" in result ? result.deleteError : null}
        deleting={deleting}
      />
    </div>
  );
}
