import { useEffect } from "react";
import { Pill } from "capsomer/react/status";
import { Text } from "capsomer/react/text";
import { TextField } from "capsomer/react/field";
import { confirm } from "capsomer/behavior/confirm-dialog";
import "~/styles/member.css";

const HISTORY_WORDS: Record<string, string> = {
  "passkey-added": "Passkey added",
  "passkey-removed": "Passkey removed",
  "sign-in-linked": "Sign-in method added",
  "sign-in-unlinked": "Sign-in method removed",
  "email-changed": "Email address changed",
  recovery: "Signed in by email with no passkey left",
};
const SIGN_IN_VIA: Record<string, string> = {
  link: "Signed in with an email link",
  code: "Signed in with an email code",
  passkey: "Signed in with a passkey",
};
function historyWords(kind: string, via: string | null): string {
  if (kind === "sign-in") return (via && SIGN_IN_VIA[via]) || "Signed in";
  return HISTORY_WORDS[kind] ?? "Account change";
}

type When = (value: string | Date) => string | null;

export function PasskeyRows({
  passkeys,
  renaming,
  setRenaming,
  rename,
  remove,
  when,
}: {
  passkeys: Array<{
    id: string;
    name: string;
    provider: string;
    createdAt: string | Date | null;
    lastUsedAt: string | Date | null;
    credentialId: string;
  }>;
  renaming: string | null;
  setRenaming: (id: string | null) => void;
  rename: (id: string, form: HTMLFormElement) => Promise<void>;
  remove: (id: string, credentialId: string) => Promise<void>;
  when: When;
}) {
  // Opening the rename form moves focus to its field (the Rename button it replaced is gone). Cancel puts focus back
  // on that row's Rename button; Save leaves it to the status message the page shows.
  useEffect(() => {
    if (renaming) document.getElementById(`name-${renaming}`)?.focus();
  }, [renaming]);
  return (
    <ul className="member-rows" aria-label="Your passkeys">
      {passkeys.map((p) =>
        renaming === p.id ? (
          <li key={p.id}>
            <form
              className="cap-cluster"
              onSubmit={(event) => {
                event.preventDefault();
                void rename(p.id, event.currentTarget);
              }}
            >
              <TextField
                id={`name-${p.id}`}
                name="name"
                label={`New name for ${p.name}`}
                labelHidden
                defaultValue={p.name}
                maxLength={60}
                required
              />
              <button type="submit" className="cap-btn">
                Save
              </button>
              <button
                type="button"
                className="cap-btn"
                data-variant="quiet"
                onClick={() => {
                  setRenaming(null);
                  requestAnimationFrame(() => document.getElementById(`rename-${p.id}`)?.focus());
                }}
              >
                Cancel
              </button>
            </form>
          </li>
        ) : (
          <li key={p.id}>
            <div className="member-row-main">
              <strong>{p.name}</strong>
              <Text size="small" tone="muted">
                {p.provider !== p.name ? `${p.provider}. ` : ""}
                {p.createdAt ? `Added ${when(p.createdAt)}. ` : ""}
                {p.lastUsedAt ? `Last used ${when(p.lastUsedAt)}.` : "Not used to sign in yet."}
              </Text>
            </div>
            <div className="member-row-side">
              <button
                type="button"
                id={`rename-${p.id}`}
                className="cap-btn"
                data-variant="quiet"
                aria-label={`Rename passkey ${p.name}`}
                onClick={() => setRenaming(p.id)}
              >
                Rename
              </button>
              <button
                type="button"
                className="cap-btn"
                data-variant="quiet"
                aria-label={`Remove passkey ${p.name}`}
                onClick={(event) =>
                  void confirm({
                    title: `Remove passkey ${p.name}?`,
                    ...(passkeys.length === 1
                      ? { lead: "This is your only passkey: you will sign in by email." }
                      : {}),
                    body: [],
                    action: "Remove passkey",
                    returnTo: event.currentTarget,
                    perform: () => remove(p.id, p.credentialId),
                  })
                }
              >
                Remove
              </button>
            </div>
          </li>
        ),
      )}
    </ul>
  );
}

export function DeviceRows({
  sessions,
  signOut,
  when,
}: {
  sessions: Array<{
    id: string;
    device: string | null;
    current: boolean;
    signedInAt: string | Date;
    lastActiveAt: string | Date;
    location: string | null;
  }>;
  signOut: (id: string) => void;
  when: When;
}) {
  return (
    <ul className="member-rows" aria-label="Your signed-in devices">
      {sessions.map((s) => (
        <li key={s.id}>
          <div className="member-row-main">
            <strong>
              {s.device ?? "Unknown device"}
              {s.current ? (
                <>
                  {" "}
                  <Pill tone="ok">This device</Pill>
                </>
              ) : null}
            </strong>
            {s.current ? null : (
              <Text size="small" tone="muted">
                Signed in {when(s.signedInAt)}. Last active {when(s.lastActiveAt)}
                {s.location ? ` near ${s.location}` : ""}.
              </Text>
            )}
          </div>
          {s.current ? null : (
            <div className="member-row-side">
              <button
                type="button"
                className="cap-btn"
                data-variant="quiet"
                aria-label={`Sign out ${s.device ?? "Unknown device"}, signed in ${when(s.signedInAt)}`}
                onClick={() => signOut(s.id)}
              >
                Sign out
              </button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

export function ActivityRows({
  history,
  when,
}: {
  history: Array<{
    at: string | Date;
    kind: string;
    via: string | null;
    device: string | null;
    location: string | null;
  }>;
  when: When;
}) {
  return (
    <ul className="member-rows" aria-label="Your recent security activity">
      {history.map((h, i) => (
        <li key={`${new Date(h.at).getTime()}-${i}`}>
          <div className="member-row-main">
            <span>{historyWords(h.kind, h.via)}</span>
            {h.device || h.location ? (
              <Text size="small" tone="muted">
                {h.device ?? ""}
                {h.device && h.location ? ", " : ""}
                {h.location ? `near ${h.location}` : ""}
              </Text>
            ) : null}
          </div>
          <Text size="small" tone="muted" className="member-row-side">
            {when(h.at)}
          </Text>
        </li>
      ))}
    </ul>
  );
}
