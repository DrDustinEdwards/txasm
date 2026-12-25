import { useActionData } from "react-router";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Pill } from "capsomer/react/status";
import { ButtonLink, Link } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import type { Route } from "./+types/admin.officers";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea } from "~/lib/auth.server";
import { getDataAccess, isAdmin } from "~/lib/data-access";
import { OFFICER_SECTION_LABELS, OFFICER_SECTIONS, type OfficerSection } from "~/lib/vocab";
import { termLabel } from "~/lib/data-access/officers";
import { AdminPage } from "~/components/admin-page";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { queryList, type ListSpec } from "capsomer/behavior/admin-list";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Branch Officers"));
}

type OfficerRow = Awaited<
  ReturnType<ReturnType<typeof getDataAccess>["branchOfficers"]["listAll"]>
>[number];

/** The table's address: ?show=officer|board|past&q=&sort=&dir=. A person has a page of their own (a long form). */
const spec: ListSpec<OfficerRow> = {
  search: (row) => `${row.name ?? ""} ${row.role ?? ""} ${row.affiliation ?? ""}`,
  filters: [
    {
      key: "show",
      label: "Show",
      options: OFFICER_SECTIONS.map((section) => ({
        value: section,
        label: OFFICER_SECTION_LABELS[section],
        test: (row: OfficerRow) => row.section === section,
      })) as never,
    },
  ],
  sorts: {
    order: (row) => row.sortOrder,
    name: (row) => row.name,
    office: (row) => row.role,
    affiliation: (row) => row.affiliation,
    term: (row) => row.termStart ?? row.termEnd,
  },
  sort: { key: "order", dir: "asc" },
  perPage: 100,
};

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireArea(request, "content");
  const da = getDataAccess(context.get(cloudflareContext).env);
  // Who may open the admin area is the admins' to see and change; an officer editing this page gets the list alone.
  const access = isAdmin(actor) ? Object.fromEntries(await da.officerAccess.list(actor)) : null;
  const rows = await da.branchOfficers.listAll(actor);
  const { matching: _matching, ...list } = queryList(rows, new URL(request.url), spec);
  return { list, access };
}

type Row = OfficerRow;

/** A person's term as the table shows it: the printed one, or the years. */
const termOf = (row: Row) => <span className="nowrap">{termLabel(row) ?? "–"}</span>;

export default function AdminOfficers({ loaderData }: Route.ComponentProps) {
  const { list, access } = loaderData;
  const status = useActionStatus(useActionData());
  const base = "/admin/officers";
  const section = list.state.filters.show as OfficerSection;
  const current = section === "officer";
  const officerHref = (id: string) => `${base}/${id}?section=${section}`;

  const columns: AdminListColumn<Row>[] = [
    {
      key: "name",
      header: "Name",
      sortable: true,
      cell: (r) => (
        <>
          <Link to={officerHref(r.id)} className="nowrap">
            {r.name ?? "Not recorded"}
          </Link>
          <span className="sub phone-sub">{r.role}</span>
        </>
      ),
    },
    { key: "office", header: "Office", sortable: true, drop: 1, cell: (r) => r.role ?? "–" },
    {
      key: "affiliation",
      header: "Affiliation",
      sortable: true,
      drop: 2,
      cell: (r) => r.affiliation ?? "–",
    },
    { key: "term", header: "Term", sortable: true, drop: 1, phone: "key", cell: termOf },
    ...(access && current
      ? [
          {
            key: "access",
            header: "Admin Area",
            phone: "status" as const,
            cell: (r: Row) => {
              const mine = access[r.id];
              return mine ? (
                <Pill tone="ok">{mine.areas.length} Areas</Pill>
              ) : (
                <Pill tone="muted">No Access</Pill>
              );
            },
          },
        ]
      : []),
  ];

  return (
    <AdminPage
      title="Branch Officers"
      actions={
        <ButtonLink to={`${base}/new?section=${section}`} variant="primary">
          Add Person
        </ButtonLink>
      }
    >
      <FormStatus status={status} />

      <AdminList
        base={base}
        spec={spec}
        view={list}
        columns={columns}
        caption={OFFICER_SECTION_LABELS[section]}
        noun="people"
        searchLabel="Search Officers"
        rowName={(r) => r.name ?? "this entry"}
        rowAction={(r) => (
          <ButtonLink to={officerHref(r.id)} size="sm">
            Edit<span className="cap-sr-only"> {r.name ?? "this entry"}</span>
          </ButtonLink>
        )}
        empty={<Empty kind="nothing-yet" title="No officers yet." />}
      />
    </AdminPage>
  );
}
