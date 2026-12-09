import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { Link } from "capsomer/react/link";
import { formatDate } from "capsomer/behavior/time";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { AdminPage } from "~/components/admin-page";
import { PageFind } from "~/components/page-find";
import type { Route } from "./+types/admin.editions.$editionId.emails";
import { pageTitle } from "~/lib/site-meta";
import { requireChairEdition } from "~/lib/auth.server";
import { DATE_TIME } from "~/lib/format";
import { SENT_EMAIL_KIND_LABELS, SENT_EMAIL_KINDS, type SentEmailKind } from "~/lib/vocab";
import "~/styles/admin-pages.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Sent email"));
}

const OUTCOME_TONES = { sent: "ok", not_configured: "warn", failed: "crit" } as const;
const OUTCOME_LABELS = {
  sent: "Sent",
  not_configured: "Not sent, email is off",
  failed: "Failed",
} as const;

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
  const show = SENT_EMAIL_KINDS.find((known) => known === url.searchParams.get("show")) ?? "all";
  const rows = await da.emailLog.list(actor, edition.id, show === "all" ? undefined : [show]);
  const needle = q.toLowerCase();
  return {
    edition,
    q,
    show: show as "all" | SentEmailKind,
    rows: rows.filter(
      (row) =>
        !needle ||
        `${row.toEmail} ${row.toName ?? ""} ${row.subject}`.toLowerCase().includes(needle),
    ),
  };
}

export default function EditionEmails({ loaderData }: Route.ComponentProps) {
  const { edition, rows, q, show } = loaderData;
  return (
    <AdminPage title="Sent email" edition={edition}>
      <PageFind
        base={`/admin/editions/${edition.id}/emails`}
        q={q}
        show={show}
        labelFor="Find an address, a name or a subject"
        placeholder="Find an address, a name or a subject"
        shows={[
          { key: "all", label: "All email" },
          ...SENT_EMAIL_KINDS.map((key) => ({ key, label: SENT_EMAIL_KIND_LABELS[key] })),
        ]}
      />
      {rows.length === 0 ? (
        <Empty
          kind="nothing-yet"
          title="No email has been sent for this meeting."
          action={<Link to={`/admin/editions/${edition.id}/presenters`}>Email presenters</Link>}
        />
      ) : (
        <ul className="divided" aria-label="Sent email">
          {rows.map((row) => (
            <li key={row.id} className="row-pad">
              <div className="cap-spread">
                <Stack gap={1}>
                  <strong>{row.subject}</strong>
                  <Text as="span" size="small" tone="muted">
                    To {row.toName ? `${row.toName}, ` : ""}
                    {row.toEmail}. {SENT_EMAIL_KIND_LABELS[row.kind]}
                    {row.sentBy ? ` by ${row.sentBy}` : ""}, {formatDate(row.createdAt, DATE_TIME)}.
                  </Text>
                </Stack>
                <Pill tone={OUTCOME_TONES[row.outcome]}>
                  {OUTCOME_LABELS[row.outcome]}
                  {row.detail ? ` (${row.detail})` : ""}
                </Pill>
              </div>
            </li>
          ))}
        </ul>
      )}
    </AdminPage>
  );
}
