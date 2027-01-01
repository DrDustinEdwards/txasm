import { Empty } from "capsomer/react/empty";
import { ButtonLink } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import { pageEnvelope } from "capsomer/react/pagination";
import { formatDate } from "capsomer/behavior/time";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { AdminPage } from "~/components/admin-page";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { readListState, type ListShape } from "capsomer/behavior/admin-list";
import type { Route } from "./+types/admin.editions.$editionId.emails";
import { pageTitle } from "~/lib/site-meta";
import { requireChairEdition } from "~/lib/auth.server";
import { DATE_MEDIUM, TIME_OF_DAY } from "~/lib/format";
import { SENT_EMAIL_FIND_MAX, SENT_EMAIL_KIND_LABELS, SENT_EMAIL_KINDS } from "~/lib/vocab";
import "capsomer/pagination.css";
import "~/styles/admin-pages.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Emails"));
}

const OUTCOME_TONES = {
  sending: "warn",
  sent: "ok",
  not_configured: "warn",
  failed: "crit",
} as const;
const OUTCOME_LABELS = {
  sending: "Not Confirmed",
  sent: "Sent",
  not_configured: "Email Off",
  failed: "Failed",
} as const;

const PER_PAGE = 50;

/** The table's address: ?q=&kind=&page=. The data layer reads it (emailLog.list), newest first. */
const spec = {
  search: true,
  filters: [
    {
      key: "kind",
      label: "Type",
      options: [
        { value: "all", label: "All Email" },
        ...SENT_EMAIL_KINDS.map((kind) => ({ value: kind, label: SENT_EMAIL_KIND_LABELS[kind] })),
      ],
    },
  ],
  sorts: { sent: true },
  sort: { key: "sent", dir: "desc" },
  perPage: PER_PAGE,
} as const satisfies ListShape;

// The search box and the filter are answered by the data layer's search, so a search reaches every mail the meeting
// logged, not only a recent few.
export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const state = readListState(new URL(request.url), spec);
  const kind = SENT_EMAIL_KINDS.find((known) => known === state.filters.kind);
  const filter = { kinds: kind ? [kind] : undefined, text: state.q.slice(0, SENT_EMAIL_FIND_MAX) };
  const tally = await da.emailLog.counts(actor, edition.id, filter);
  const paging = pageEnvelope(state.page, PER_PAGE, tally.matching);
  const rows = await da.emailLog.list(actor, edition.id, {
    ...filter,
    offset: paging.offset,
    limit: PER_PAGE,
  });
  return {
    edition,
    list: {
      state: { ...state, page: paging.page },
      counts: { kind: { all: tally.logged, ...tally.byKind } },
      total: tally.matching,
      all: tally.logged,
      pageCount: paging.pageCount,
      rows,
    },
  };
}

export default function EditionEmails({ loaderData }: Route.ComponentProps) {
  const { edition, list } = loaderData;
  const columns: AdminListColumn<(typeof list.rows)[number]>[] = [
    {
      key: "subject",
      header: "Subject",
      cell: (row) => (
        <>
          {row.subject}
          <span className="sub phone-sub">To {row.toName || row.toEmail}</span>
        </>
      ),
    },
    {
      key: "to",
      header: "To",
      cell: (row) => (
        <>
          {row.toName || row.toEmail}
          {row.toName ? <span className="sub">{row.toEmail}</span> : null}
        </>
      ),
    },
    {
      key: "kind",
      header: "Type",
      drop: 1,
      cell: (row) => (
        <>
          {SENT_EMAIL_KIND_LABELS[row.kind]}
          {row.sentBy ? <span className="sub">By {row.sentBy}</span> : null}
        </>
      ),
    },
    {
      key: "when",
      header: "Sent",
      phone: "key",
      cell: (row) => (
        <>
          <span className="nowrap">{formatDate(row.createdAt, DATE_MEDIUM)}</span>{" "}
          <span className="sub nowrap">{formatDate(row.createdAt, TIME_OF_DAY)}</span>
        </>
      ),
    },
    {
      key: "outcome",
      header: "Result",
      phone: "status",
      cell: (row) => (
        <Pill tone={OUTCOME_TONES[row.outcome]}>
          {OUTCOME_LABELS[row.outcome]}
          {row.outcome === "failed" && row.detail ? ` (${row.detail})` : ""}
        </Pill>
      ),
    },
  ];
  return (
    <AdminPage
      title="Emails"
      edition={edition}
      actions={
        <>
          <ButtonLink to={`/admin/editions/${edition.id}/registrations/email`}>
            Email Everyone Registered
          </ButtonLink>
          <ButtonLink to={`/admin/editions/${edition.id}/presenters`}>Email Presenters</ButtonLink>
        </>
      }
    >
      <AdminList
        base={`/admin/editions/${edition.id}/emails`}
        spec={spec}
        view={list}
        columns={columns}
        caption="Sent email"
        noun="emails"
        searchLabel="Search by Address, Name, or Subject"
        rowName={(row) => row.subject}
        empty={<Empty kind="nothing-yet" title="No email has been sent for this meeting." />}
      />
    </AdminPage>
  );
}
