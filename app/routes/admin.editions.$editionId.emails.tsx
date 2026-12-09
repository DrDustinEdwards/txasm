import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { Link, routerRenderLink } from "capsomer/react/link";
import { Pagination } from "capsomer/react/pagination";
import { formatDate } from "capsomer/behavior/time";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { AdminPage } from "~/components/admin-page";
import { findHref, findList, PageFind } from "~/components/page-find";
import type { Route } from "./+types/admin.editions.$editionId.emails";
import { pageTitle } from "~/lib/site-meta";
import { requireChairEdition } from "~/lib/auth.server";
import { DATE_TIME } from "~/lib/format";
import { SENT_EMAIL_KIND_LABELS, SENT_EMAIL_KINDS, type SentEmailKind } from "~/lib/vocab";
import "capsomer/pagination.css";
import "~/styles/admin-pages.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Sent Email"));
}

const OUTCOME_TONES = { sent: "ok", not_configured: "warn", failed: "crit" } as const;
const OUTCOME_LABELS = {
  sent: "Sent",
  not_configured: "Not sent, email is off",
  failed: "Failed",
} as const;

const PER_PAGE = 50;
// Every mail the meeting logged, not the latest 200, so a search finds an early one.
const ALL_MAIL = 100_000;
const SHOWS = ["all", ...SENT_EMAIL_KINDS] as const;

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const all = await da.emailLog.list(actor, edition.id, undefined, ALL_MAIL);
  const kindIs = (kind: SentEmailKind) => (row: (typeof all)[number]) => row.kind === kind;
  const { rows, ...list } = findList(all, new URL(request.url), {
    shows: SHOWS,
    keep: {
      all: () => true,
      ...(Object.fromEntries(SENT_EMAIL_KINDS.map((kind) => [kind, kindIs(kind)])) as Record<
        SentEmailKind,
        (row: (typeof all)[number]) => boolean
      >),
    },
    text: (row) => `${row.toEmail} ${row.toName ?? ""} ${row.subject}`,
    perPage: PER_PAGE,
  });
  return { edition, rows, logged: all.length, ...list };
}

export default function EditionEmails({ loaderData }: Route.ComponentProps) {
  const { edition, rows, logged, q, show, counts, page, pageCount, total } = loaderData;
  const base = `/admin/editions/${edition.id}/emails`;
  return (
    <AdminPage title="Sent Email" edition={edition}>
      <PageFind
        base={base}
        q={q}
        show={show}
        labelFor="Find an address, a name or a subject"
        placeholder="Find an address, a name or a subject"
        shows={[
          { key: "all", label: "All email", count: counts.all },
          ...SENT_EMAIL_KINDS.map((key) => ({
            key,
            label: SENT_EMAIL_KIND_LABELS[key],
            count: counts[key],
          })),
        ]}
      />
      {logged === 0 ? (
        <Empty
          kind="nothing-yet"
          title="No email has been sent for this meeting."
          action={<Link to={`/admin/editions/${edition.id}/presenters`}>Email presenters</Link>}
        />
      ) : rows.length === 0 ? (
        <Empty kind="no-match" title="No email matches." />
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
      <Pagination
        page={page}
        pageCount={pageCount}
        total={total}
        perPage={PER_PAGE}
        noun="emails"
        hrefFor={findHref(base, q, show)}
        label="Sent email pages"
        renderLink={routerRenderLink}
      />
    </AdminPage>
  );
}
