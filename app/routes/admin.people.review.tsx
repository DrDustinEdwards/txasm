import { Empty } from "capsomer/react/empty";
import { ButtonLink } from "capsomer/react/link";
import "~/styles/admin-pages.css";
import type { Route } from "./+types/admin.people.review";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { AdminPage } from "~/components/admin-page";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { queryList, type ListSpec } from "capsomer/behavior/admin-list";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Names to Review"));
}

const OFFICERS = "Officers, Awards and Mentors";
const AUTHORS = "Abstract Authors";

type Suggestion = {
  id: string;
  names: string[];
  reason: string;
  institutions: string[];
  source: string;
};

/** The table's address: ?q=&source=&sort=&dir=&page=. */
const spec: ListSpec<Suggestion> = {
  search: (row) => `${row.names.join(" ")} ${row.reason} ${row.institutions.join(" ")}`,
  filters: [
    {
      key: "source",
      label: "Found In",
      options: [
        { value: "all", label: "Everywhere", test: () => true },
        { value: "officers", label: OFFICERS, test: (row) => row.source === OFFICERS },
        { value: "authors", label: AUTHORS, test: (row) => row.source === AUTHORS },
      ],
    },
  ],
  sorts: {
    names: (row) => row.names.join(" and "),
    reason: (row) => row.reason,
    source: (row) => row.source,
  },
  sort: { key: "names", dir: "asc" },
  perPage: 40,
};

// The names the matching left alone, listed whenever an admin asks, not only in the answer to the run that found them.
export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireArea(request, "people");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const { officers, authors } = await da.people.listToReview(actor);
  const all: Suggestion[] = [
    ...officers.suggestions.map((s, i) => ({ ...s, id: `o${i}`, source: OFFICERS })),
    ...authors.suggestions.map((s, i) => ({ ...s, id: `a${i}`, source: AUTHORS })),
  ];
  const { matching: _matching, ...list } = queryList(all, new URL(request.url), spec);
  return { list };
}

export default function NamesToReview({ loaderData }: Route.ComponentProps) {
  const { list } = loaderData;
  const columns: AdminListColumn<Suggestion>[] = [
    {
      key: "names",
      header: "Names",
      sortable: true,
      cell: (row) => (
        <>
          {row.names.join(" and ")}
          <span className="sub phone-sub">{row.reason}</span>
        </>
      ),
    },
    {
      key: "reason",
      header: "Why",
      sortable: true,
      cell: (row) =>
        row.institutions.length > 0 ? `${row.reason}: ${row.institutions.join("; ")}` : row.reason,
    },
    { key: "source", header: "Found In", sortable: true, drop: 1, cell: (row) => row.source },
  ];
  return (
    <AdminPage title="Names to Review" crumbs={[{ label: "People", href: "/admin/people" }]}>
      <AdminList
        base="/admin/people/review"
        spec={spec}
        view={list}
        columns={columns}
        caption="Names to review"
        noun="names"
        searchLabel="Search Names"
        rowName={(row) => row.names.join(" and ")}
        rowAction={(row) => (
          <ButtonLink to={`/admin/people?q=${encodeURIComponent(row.names[0] ?? "")}`} size="sm">
            Find<span className="cap-sr-only"> {row.names[0]} in People</span>
          </ButtonLink>
        )}
        empty={<Empty kind="nothing-yet" title="Nothing to review." />}
      />
    </AdminPage>
  );
}
