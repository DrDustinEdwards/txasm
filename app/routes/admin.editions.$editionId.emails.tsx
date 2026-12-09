import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { Link, routerRenderLink } from "capsomer/react/link";
import { Pagination, pageEnvelope, parsePage } from "capsomer/react/pagination";
import { formatDate } from "capsomer/behavior/time";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { AdminPage } from "~/components/admin-page";
import { findHref, PageFind } from "~/components/page-find";
import type { Route } from "./+types/admin.editions.$editionId.emails";
import { pageTitle } from "~/lib/site-meta";
import { requireChairEdition } from "~/lib/auth.server";
import { DATE_TIME } from "~/lib/format";
import { SENT_EMAIL_FIND_MAX, SENT_EMAIL_KIND_LABELS, SENT_EMAIL_KINDS } from "~/lib/vocab";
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
const SHOWS = ["all", ...SENT_EMAIL_KINDS] as const;

// The find box and the filter are answered by the data layer's search, so a search reaches every mail the meeting
// logged, not only a recent few.
export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, SENT_EMAIL_FIND_MAX);
  const show = SHOWS.find((known) => known === url.searchParams.get("show")) ?? "all";
  const filter = { kinds: show === "all" ? undefined : [show], text: q };
  const tally = await da.emailLog.counts(actor, edition.id, filter);
  const paging = pageEnvelope(parsePage(url.searchParams.get("page")), PER_PAGE, tally.matching);
  const rows = await da.emailLog.list(actor, edition.id, {
    ...filter,
    offset: paging.offset,
    limit: PER_PAGE,
  });
  return {
    edition,
    rows,
    logged: tally.logged,
    q,
    show,
    counts: { all: tally.logged, ...tally.byKind },
    page: paging.page,
    pageCount: paging.pageCount,
    total: tally.matching,
  };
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
