import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Form, useActionData, useNavigation } from "react-router";
import { Pill } from "capsomer/react/status";
import { ButtonLink, Link } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { Field, TextField } from "capsomer/react/field";
import { Panel } from "capsomer/react/panel";
import { SortOrderField } from "~/components/sort-order-field";
import type { Route } from "./+types/admin.officers";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea } from "~/lib/auth.server";
import { getDataAccess, isAdmin } from "~/lib/data-access";
import { OfficerAccessForm } from "~/components/officer-access-form";
import { OFFICER_SECTION_LABELS, OFFICER_SECTIONS, type OfficerSection } from "~/lib/vocab";
import { ValidationError } from "~/lib/data-access/core";
import { termLabel } from "~/lib/data-access/officers";
import { AdminPage } from "~/components/admin-page";
import { AdminList, type ListColumn } from "~/components/list-view";
import { queryList, type ListSpec } from "~/lib/list-query";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { runAdminIntent, parseSortOrder, FORM_LIMIT } from "~/lib/form.server";
import { ConfirmForm } from "~/components/confirm-form";
import { NativeSelect } from "capsomer/react/select-native";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Branch Officers"));
}

type OfficerRow = Awaited<
  ReturnType<ReturnType<typeof getDataAccess>["branchOfficers"]["listAll"]>
>[number];

/** The table's address: ?show=officer|board|past&q=&sort=&dir=, and ?edit=<id> or ?edit=new for the panel. */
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
  const url = new URL(request.url);
  const edit = url.searchParams.get("edit");
  const list = queryList(rows, url, spec);
  return {
    list: {
      state: list.state,
      counts: list.counts,
      total: list.total,
      all: list.all,
      pageCount: list.pageCount,
      rows: list.rows,
    },
    // The row being edited (?edit=<id>), or a blank form (?edit=new): the edit panel over the table.
    editing: edit === "new" ? "new" : (rows.find((row) => row.id === edit) ?? null),
    access,
  };
}

function optionalYear(value: FormDataEntryValue | null): number | null {
  const raw = String(value ?? "").trim();
  if (raw === "") return null;
  const n = Number(raw);
  if (!Number.isInteger(n)) throw new ValidationError("A term year is a whole number.");
  return n;
}

function readInput(form: FormData) {
  const text = (key: string) => String(form.get(key) ?? "");
  return {
    section: text("section") as OfficerSection,
    role: text("role"),
    name: text("name"),
    affiliation: text("affiliation"),
    location: text("location"),
    phone: text("phone"),
    email: text("email"),
    term: text("term"),
    termStart: optionalYear(form.get("termStart")),
    termEnd: optionalYear(form.get("termEnd")),
    sortOrder: parseSortOrder(form.get("sortOrder")),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "content");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");

  const id = String(form.get("id") ?? "");
  return runAdminIntent(intent, "/admin/officers", {
    remove: async () => (id ? da.branchOfficers.remove(actor, id) : undefined),
    create: () => da.branchOfficers.create(actor, readInput(form)),
    update: () => da.branchOfficers.update(actor, id, readInput(form)),
    access: () =>
      da.officerAccess.set(actor, id, {
        email: String(form.get("accountEmail") ?? ""),
        areas: form.getAll("areas").map(String),
      }),
    "access-remove": () => da.officerAccess.remove(actor, id),
  });
}

type Row = OfficerRow;

function OfficerFields({ row, section }: { row?: Row; section: OfficerSection }) {
  const p = row ? `o-${row.id}` : `new-${section}`;
  return (
    <div className="cap-grid" data-cols="2">
      <Field label="Section" id={`${p}-section`}>
        <NativeSelect
          name="section"
          defaultValue={row?.section ?? section}
          options={OFFICER_SECTIONS.map((s) => ({ value: s, label: OFFICER_SECTION_LABELS[s] }))}
        />
      </Field>
      <TextField id={`${p}-role`} name="role" label="Office" defaultValue={row?.role ?? ""} />
      <TextField id={`${p}-name`} name="name" label="Name" defaultValue={row?.name ?? ""} />
      <TextField
        id={`${p}-affiliation`}
        name="affiliation"
        label="Affiliation or Institution"
        defaultValue={row?.affiliation ?? ""}
      />
      <TextField
        id={`${p}-termStart`}
        name="termStart"
        label="Term Start Year"
        help="A term begins on July 1 of this year."
        inputMode="numeric"
        defaultValue={row?.termStart ?? ""}
      />
      <TextField
        id={`${p}-termEnd`}
        name="termEnd"
        label="Term End Year"
        help="A term ends on June 30 of this year."
        inputMode="numeric"
        defaultValue={row?.termEnd ?? ""}
      />
      <TextField
        id={`${p}-term`}
        name="term"
        label="Term, as Printed"
        defaultValue={row?.term ?? ""}
      />
      <TextField
        id={`${p}-location`}
        name="location"
        label="Location"
        defaultValue={row?.location ?? ""}
      />
      <TextField id={`${p}-phone`} name="phone" label="Phone" defaultValue={row?.phone ?? ""} />
      <TextField
        id={`${p}-email`}
        name="email"
        label="Email"
        type="email"
        defaultValue={row?.email ?? ""}
      />
      <SortOrderField id={`${p}-sortOrder`} defaultValue={row?.sortOrder} />
    </div>
  );
}

/** A person's term as the table shows it: the printed one, or the years. */
const termOf = (row: Row) => <span className="nowrap">{termLabel(row) ?? "–"}</span>;

export default function AdminOfficers({ loaderData }: Route.ComponentProps) {
  const { list, editing, access } = loaderData;
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const status = useActionStatus(actionData);
  const base = "/admin/officers";
  const section = list.state.filters.show as OfficerSection;
  const current = section === "officer";
  const editHref = (id: string) => `${base}?show=${section}&edit=${id}`;
  const row = typeof editing === "object" ? (editing ?? undefined) : undefined;

  const columns: ListColumn<Row>[] = [
    {
      key: "name",
      header: "Name",
      sortable: true,
      cell: (r) => (
        <>
          <Link to={editHref(r.id)}>{r.name ?? "Not recorded"}</Link>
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
                <Link to={`${editHref(r.id)}#access`}>
                  <Pill tone="ok">{mine.areas.length} Areas</Pill>
                </Link>
              ) : (
                <Link to={`${editHref(r.id)}#access`}>
                  <Pill tone="muted">No Access</Pill>
                </Link>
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
        <ButtonLink to={`${base}?show=${section}&edit=new`} variant="primary">
          Add Person
        </ButtonLink>
      }
    >
      <FormStatus status={status} />

      {editing !== null ? (
        <Panel
          key={row?.id ?? "new"}
          title={row ? `Edit ${row.name ?? "Entry"}` : "Add Person"}
          headingId="officer-edit-heading"
        >
          <Stack gap={6}>
            <Stack as={Form} method="post" noValidate gap={4}>
              <input type="hidden" name="intent" value={row ? "update" : "create"} />
              {row ? <input type="hidden" name="id" value={row.id} /> : null}
              <OfficerFields row={row} section={section} />
              <div className="cap-cluster">
                <button
                  type="submit"
                  disabled={submitting}
                  className="cap-btn"
                  data-variant="primary"
                >
                  {row ? "Save" : submitting ? "Adding..." : "Add"}
                </button>
                <ButtonLink to={`${base}?show=${section}`}>Close</ButtonLink>
              </div>
            </Stack>
            {row && access && row.section === "officer" ? (
              <OfficerAccessForm
                officerId={row.id}
                name={row.name ?? "this officer"}
                listedEmail={row.email ?? ""}
                access={access[row.id] ?? undefined}
                submitting={submitting}
              />
            ) : null}
            {row ? (
              <ConfirmForm
                intent="remove"
                fields={{ id: row.id }}
                variant="danger"
                confirm={{ title: `Remove ${row.name ?? "this entry"}?`, action: "Remove Entry" }}
              >
                Remove<span className="cap-sr-only"> {row.name ?? "this entry"}</span>
              </ConfirmForm>
            ) : null}
          </Stack>
        </Panel>
      ) : null}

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
          <ButtonLink to={editHref(r.id)} size="sm">
            Edit<span className="cap-sr-only"> {r.name ?? "this entry"}</span>
          </ButtonLink>
        )}
        empty={<Empty kind="nothing-yet" title="No officers yet." />}
      />
    </AdminPage>
  );
}
