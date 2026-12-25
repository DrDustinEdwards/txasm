import { AdminForm } from "~/components/admin-form";
import { AddPanel, FormSection, useAddPanel, PanelButton } from "~/components/form-layout";
import { errorFor, fieldErrorsOf } from "~/lib/field-errors";
import { requireFields } from "~/lib/admin-form.server";
import { ConfirmForm } from "~/components/confirm-form";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { useActionData } from "react-router";
import { TextField } from "capsomer/react/field";
import { Empty } from "capsomer/react/empty";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { queryList, type ListSpec } from "capsomer/behavior/admin-list";
import "~/styles/admin-pages.css";
import type { Route } from "./+types/admin.people.schools";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { runAdminIntent, FORM_LIMIT } from "~/lib/form.server";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "School Names"));
}

// Other ways a school is printed (an abbreviation, an older name, another spelling). Matching names to people reads
// each as the school beside it.
type Alias = { id: string; alias: string; name: string; formerUntil: number | null };

/** The table's address: ?q=&sort=&dir=&page=. */
const spec: ListSpec<Alias> = {
  search: (row) => `${row.alias} ${row.name}`,
  sorts: { school: (row) => row.name, alias: (row) => row.alias },
  sort: { key: "school", dir: "asc" },
  perPage: 50,
};

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireArea(request, "people");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const aliases = await da.institutionAliases.list(actor);
  const { matching: _matching, ...list } = queryList(aliases, new URL(request.url), spec);
  return { list };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "people");
  const { institutionAliases } = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const text = (name: string) => String(form.get(name) ?? "");
  return runAdminIntent(text("intent"), "/admin/people/schools", {
    create: () => {
      requireFields(form, { alias: "another way the school is written", name: "the school" }, "");
      const until = text("formerUntil").trim();
      return institutionAliases.create(actor, {
        alias: text("alias"),
        name: text("name"),
        formerUntil: until ? Number(until) : null,
      });
    },
    remove: () => institutionAliases.remove(actor, text("id")),
  });
}

export default function AdminSchoolNames({ loaderData }: Route.ComponentProps) {
  const { list } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const add = useAddPanel(actionData, "create");
  const errors = fieldErrorsOf(actionData);

  const columns: AdminListColumn<Alias>[] = [
    { key: "school", header: "School", sortable: true, cell: (row) => row.name },
    {
      key: "alias",
      header: "Also Written",
      sortable: true,
      phone: "key",
      cell: (row) => row.alias,
    },
    {
      key: "kind",
      header: "Kind",
      cell: (row) => (
        <span className="nowrap">
          {row.formerUntil ? `Former Name, Until ${row.formerUntil}` : "Other Spelling"}
        </span>
      ),
    },
  ];

  return (
    <AdminPage
      title="School Names"
      crumbs={[{ label: "People", href: "/admin/people" }]}
      actions={
        <PanelButton panel={add} primary>
          Add School Name
        </PanelButton>
      }
    >
      <FormStatus status={status} />

      <AddPanel open={add.open} title="Add School Name" id="add-school-name">
        <AdminForm
          intent="create"
          submit="Add School Name"
          busy="Adding..."
          onCancel={add.hide}
          errors={errors}
          post={actionData}
        >
          <FormSection>
            <TextField
              id="name"
              name="name"
              label="School"
              required
              help="The school's full current name."
              error={errorFor(errors, "name")}
            />
            <TextField
              id="alias"
              name="alias"
              label="Also Written"
              required
              help="An abbreviation, a former name, or another spelling."
              error={errorFor(errors, "alias")}
            />
            <TextField
              id="formerUntil"
              name="formerUntil"
              label="Former Name Until"
              inputMode="numeric"
              help="For a former name only: the last year the school used it. Records from then keep the old name; new forms offer only the school's current name."
              error={errorFor(errors, "formerUntil")}
            />
          </FormSection>
        </AdminForm>
      </AddPanel>

      <AdminList
        base="/admin/people/schools"
        spec={spec}
        view={list}
        columns={columns}
        caption="Other spellings, by school"
        noun="school names"
        searchLabel="Search School Names"
        rowName={(row) => row.alias}
        rowAction={(row) => (
          <ConfirmForm
            intent="remove"
            fields={{ id: row.id }}
            variant="default"
            confirm={{
              title: `Remove ${row.alias}?`,
              body: [
                `People whose school is written “${row.alias}” are no longer matched to ${row.name}.`,
              ],
              action: "Remove Spelling",
            }}
          >
            Remove<span className="cap-sr-only"> {row.alias}</span>
          </ConfirmForm>
        )}
        empty={<Empty kind="nothing-yet" title="No other spellings listed yet." />}
      />
    </AdminPage>
  );
}
