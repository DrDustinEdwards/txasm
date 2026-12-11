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
import { readForm } from "@dustinedwards/site-runtime/body";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Form, useActionData, useNavigation } from "react-router";
import { formError, FORM_LIMIT } from "~/lib/form.server";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Names to Review"));
}

const OFFICERS = "Officers, Awards and Mentors";
const AUTHORS = "Abstract Authors";
const MEMBERS = "Membership List";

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
        { value: "members", label: MEMBERS, test: (row) => row.source === MEMBERS },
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
  const { officers, authors, members } = await da.people.listToReview(actor);
  const all: Suggestion[] = [
    ...officers.suggestions.map((s, i) => ({ ...s, id: `o${i}`, source: OFFICERS })),
    ...authors.suggestions.map((s, i) => ({ ...s, id: `a${i}`, source: AUTHORS })),
    ...members.suggestions.map((s, i) => ({ ...s, id: `m${i}`, source: MEMBERS })),
  ];
  const { matching: _matching, ...list } = queryList(all, new URL(request.url), spec);
  return { list };
}

// A name on the membership list that is not the person on file: its waiting lines become new people.
export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "people");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  try {
    const added = await da.memberList.addMemberListPeople(actor, String(form.get("name") ?? ""));
    return { ok: `${added} ${added === 1 ? "person" : "people"} added from the membership list.` };
  } catch (error) {
    return formError(error);
  }
}

export default function NamesToReview({ loaderData }: Route.ComponentProps) {
  const { list } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const submitting = useNavigation().state === "submitting";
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
      <FormStatus status={status} />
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
          <span className="cap-cluster" data-gap="2">
            <ButtonLink to={`/admin/people?q=${encodeURIComponent(row.names[0] ?? "")}`} size="sm">
              Find<span className="cap-sr-only"> {row.names[0]} in People</span>
            </ButtonLink>
            {row.source === MEMBERS ? (
              <Form method="post">
                <input type="hidden" name="name" value={row.names[0] ?? ""} />
                <button type="submit" className="cap-btn" data-size="sm" disabled={submitting}>
                  Add as New Person<span className="cap-sr-only"> {row.names[0]}</span>
                </button>
              </Form>
            ) : null}
          </span>
        )}
        empty={<Empty kind="nothing-yet" title="Nothing to review." />}
      />
    </AdminPage>
  );
}
