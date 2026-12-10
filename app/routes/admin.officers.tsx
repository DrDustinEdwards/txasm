import { EditDisclosure } from "~/components/hidden-subject";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Form, useActionData, useNavigation } from "react-router";
import { Field, TextField } from "capsomer/react/field";
import { Panel } from "capsomer/react/panel";
import { Text, Title } from "capsomer/react/text";
import { Disclosure } from "capsomer/react/disclosure";
import { SortOrderField } from "~/components/sort-order-field";
import type { Route } from "./+types/admin.officers";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea } from "~/lib/auth.server";
import { getDataAccess, isAdmin } from "~/lib/data-access";
import { OfficerAccessForm, type OfficerAccess } from "~/components/officer-access-form";
import { OFFICER_SECTION_LABELS, OFFICER_SECTIONS, type OfficerSection } from "~/lib/vocab";
import { ValidationError } from "~/lib/data-access/core";
import { termLabel } from "~/lib/data-access/officers";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { runAdminIntent, parseSortOrder, FORM_LIMIT } from "~/lib/form.server";
import { ConfirmForm } from "~/components/confirm-form";
import { NativeSelect } from "capsomer/react/select-native";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Branch Officers"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireArea(request, "content");
  const da = getDataAccess(context.get(cloudflareContext).env);
  // Who may open the admin area is the admins' to see and change; an officer editing this page gets the list alone.
  const access = isAdmin(actor) ? Object.fromEntries(await da.officerAccess.list(actor)) : null;
  return { rows: await da.branchOfficers.listAll(actor), access };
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

type Row = Route.ComponentProps["loaderData"]["rows"][number];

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
        label="Affiliation or institution"
        defaultValue={row?.affiliation ?? ""}
      />
      <TextField
        id={`${p}-termStart`}
        name="termStart"
        label="Term starts (June of)"
        inputMode="numeric"
        defaultValue={row?.termStart ?? ""}
      />
      <TextField
        id={`${p}-termEnd`}
        name="termEnd"
        label="Term ends (June of)"
        inputMode="numeric"
        defaultValue={row?.termEnd ?? ""}
      />
      <TextField
        id={`${p}-term`}
        name="term"
        label="Term, as printed"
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

function summary(row: Row): string {
  if (row.section === "past") {
    return [
      termLabel(row) ?? "Dates not recorded",
      row.name ?? "Not recorded",
      row.affiliation ?? "",
    ]
      .filter((p) => p.length > 0)
      .join(" · ");
  }
  return [row.name ?? "", row.affiliation ?? ""].filter((p) => p.length > 0).join(" · ");
}

function OfficerRow({
  row,
  submitting,
  access,
}: {
  row: Row;
  submitting: boolean;
  /** For an admin, on a current officer: the line's access, or null when it has none. Undefined shows no access form. */
  access?: OfficerAccess | null;
}) {
  const section = row.section;
  return (
    <li className="row-pad">
      <Stack gap={2}>
        <div className="cap-spread">
          <Stack gap={1} className="grow">
            {row.role ? (
              <Text as="span" size="small" tone="muted">
                {row.role}
              </Text>
            ) : null}
            <strong>{summary(row)}</strong>
          </Stack>
          <ConfirmForm
            intent="remove"
            fields={{ id: row.id }}
            confirm={{ title: `Remove ${row.name ?? "this entry"}?`, action: "Remove entry" }}
          >
            Remove<span className="cap-sr-only"> {row.name ?? "this entry"}</span>
          </ConfirmForm>
        </div>
        <EditDisclosure label="Edit" subject={row.name ?? "this entry"}>
          <Stack as={Form} method="post" noValidate gap={4}>
            <input type="hidden" name="intent" value="update" />
            <input type="hidden" name="id" value={row.id} />
            <OfficerFields row={row} section={section} />
            <button type="submit" disabled={submitting} className="cap-btn">
              Save
            </button>
          </Stack>
        </EditDisclosure>
        {access !== undefined ? (
          <OfficerAccessForm
            officerId={row.id}
            name={row.name ?? "this officer"}
            listedEmail={row.email ?? ""}
            access={access ?? undefined}
            submitting={submitting}
          />
        ) : null}
      </Stack>
    </li>
  );
}

// Past officers grouped by office, each office folded so the long history
// stays scannable. Offices keep the order their first row sorts in.
function PastGroups({ rows, submitting }: { rows: Row[]; submitting: boolean }) {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const office = row.role ?? "";
    groups.set(office, [...(groups.get(office) ?? []), row]);
  }
  return (
    <Stack gap={4}>
      {[...groups].map(([office, officeRows]) => (
        <Disclosure
          key={office}
          summary={`${office} (${officeRows.length})`}
          variant="card"
          size="sm"
          marker="triangle"
        >
          <ul className="divided">
            {officeRows.map((row) => (
              <OfficerRow key={row.id} row={row} submitting={submitting} />
            ))}
          </ul>
        </Disclosure>
      ))}
    </Stack>
  );
}

export default function AdminOfficers({ loaderData }: Route.ComponentProps) {
  const { rows, access } = loaderData;
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const status = useActionStatus(actionData);

  return (
    <AdminPage title="Branch Officers" narrow>
      <FormStatus status={status} />

      {OFFICER_SECTIONS.map((section) => {
        const sectionRows = rows.filter((r) => r.section === section);
        return (
          <Stack as="section" key={section} aria-labelledby={`${section}-heading`}>
            <Title as="h2" size={4} id={`${section}-heading`}>
              {OFFICER_SECTION_LABELS[section]}
            </Title>
            {sectionRows.length === 0 ? (
              <Text tone="muted">None yet.</Text>
            ) : section === "past" ? (
              <PastGroups rows={sectionRows} submitting={submitting} />
            ) : (
              <ul className="divided">
                {sectionRows.map((row) => (
                  <OfficerRow
                    key={row.id}
                    row={row}
                    submitting={submitting}
                    access={access && section === "officer" ? (access[row.id] ?? null) : undefined}
                  />
                ))}
              </ul>
            )}
          </Stack>
        );
      })}

      <Panel title="Add a Person" headingId="add-officer-heading">
        <Stack as={Form} method="post" noValidate>
          <input type="hidden" name="intent" value="create" />
          <OfficerFields section="officer" />
          <button type="submit" disabled={submitting} className="cap-btn" data-variant="primary">
            {submitting ? "Adding..." : "Add"}
          </button>
        </Stack>
      </Panel>
    </AdminPage>
  );
}
