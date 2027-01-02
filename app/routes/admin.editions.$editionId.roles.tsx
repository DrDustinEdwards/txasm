import { Field, TextField } from "capsomer/react/field";
import { notifyRole } from "~/lib/notify.server";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { NativeSelect } from "capsomer/react/select-native";
import { data, useActionData } from "react-router";
import { Suspense, useState } from "react";
import type { ComboboxOption } from "capsomer/react/combobox";
import { ComboboxFreeText } from "~/components/lazy-combobox";
import { joinParts } from "~/lib/format";
import { ConfirmForm } from "~/components/confirm-form";
import { AdminForm } from "~/components/admin-form";
import { AddPanel, FormSection, useAddPanel, PanelButton } from "~/components/form-layout";
import { errorFor, fieldErrorsOf } from "~/lib/field-errors";
import { requireFields } from "~/lib/admin-form.server";
import { GRANTABLE_ROLE_LABELS } from "~/lib/vocab";
import { Empty } from "capsomer/react/empty";
import { formatDate } from "capsomer/behavior/time";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { queryList, type ListSpec } from "capsomer/behavior/admin-list";
import { DATE_MEDIUM } from "~/lib/format";
import { AdminPage } from "~/components/admin-page";
import type { Route } from "./+types/admin.editions.$editionId.roles";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireRoleGiver } from "~/lib/auth.server";
import { getDataAccess, GRANTABLE_ROLES, orNotFound } from "~/lib/data-access";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Roles"));
}

type Grant = {
  id: string;
  userId: string;
  role: string;
  name: string | null;
  email: string;
  createdAt: Date;
};

/** The table's address: ?q=&role=&sort=&dir=&page=. */
const spec: ListSpec<Grant> = {
  search: (row) => `${row.name ?? ""} ${row.email}`,
  filters: [
    {
      key: "role",
      label: "Role",
      options: [
        { value: "all", label: "All Roles", test: () => true },
        ...(Object.keys(GRANTABLE_ROLE_LABELS) as (keyof typeof GRANTABLE_ROLE_LABELS)[]).map(
          (role) => ({
            value: role,
            label: GRANTABLE_ROLE_LABELS[role].many,
            test: (row: Grant) => row.role === role,
          }),
        ),
      ],
    },
  ],
  sorts: {
    person: (row) => row.name || row.email,
    role: (row) => row.role,
    granted: (row) => row.createdAt.getTime(),
  },
  sort: { key: "role", dir: "asc" },
  perPage: 50,
};

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireRoleGiver(request, params.editionId);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const edition = await orNotFound(da.editions.getById(actor, params.editionId));
  const grants = await da.roles.listForEdition(actor, params.editionId);
  const rows = grants.map((grant) => ({ ...grant, id: `${grant.userId}:${grant.role}` }));
  const { matching: _matching, ...list } = queryList(rows, new URL(request.url), spec);
  // The grantable roles, sent from here so the page never imports the data layer.
  return { edition, list, roles: [...GRANTABLE_ROLES] };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireRoleGiver(request, params.editionId);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");

  try {
    if (intent === "revoke") {
      const userId = String(form.get("userId") ?? "");
      const { role } = await da.roles.revoke(actor, {
        editionId: params.editionId,
        userId,
        role: String(form.get("role") ?? ""),
      });
      return { ok: `${GRANTABLE_ROLE_LABELS[role].one} removed.` };
    }

    if (intent === "grant") {
      requireFields(form, { email: "the person's email address" });
      const email = String(form.get("email") ?? "");
      const { role } = await da.roles.grant(actor, {
        editionId: params.editionId,
        email,
        role: String(form.get("role") ?? ""),
      });
      await notifyRole(env, { editionId: params.editionId, email, role });
      return { ok: `${GRANTABLE_ROLE_LABELS[role].one} added.` };
    }
  } catch (error) {
    return formError(error);
  }

  return data({ error: "Unknown action." }, { status: 400 });
}

/** The person field: type a name or an address to find someone on file, or type a new address whole. */
function PersonField({ editionId, error }: { editionId: string; error: string | undefined }) {
  const [email, setEmail] = useState("");
  const search = async (query: string, signal: AbortSignal): Promise<ComboboxOption[]> => {
    const res = await fetch(
      `/admin/editions/${editionId}/roles/people?q=${encodeURIComponent(query)}`,
      { headers: { Accept: "application/json" }, signal },
    );
    if (!res.ok) throw new Error("search failed");
    const { results } = (await res.json()) as {
      results: { name: string | null; school: string | null; email: string }[];
    };
    return results.map((person) => ({
      value: person.email,
      label: person.name ?? person.email,
      hint: joinParts([person.school, person.name ? person.email : null]) || undefined,
    }));
  };
  const common = {
    id: "email",
    label: "Person or Email",
    name: "email",
    required: true,
    error,
    help: "The person is emailed that they have been given the role.",
  };
  return (
    <Suspense
      fallback={<TextField {...common} value={email} onChange={(e) => setEmail(e.target.value)} />}
    >
      <ComboboxFreeText
        {...common}
        value={email}
        onValueChange={setEmail}
        onPick={(option) => setEmail(option.value)}
        search={search}
        minSearchLength={2}
      />
    </Suspense>
  );
}

export default function EditionRoles({ loaderData }: Route.ComponentProps) {
  const { edition, list, roles } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const add = useAddPanel(actionData, "grant");
  const errors = fieldErrorsOf(actionData);

  const columns: AdminListColumn<(typeof list.rows)[number]>[] = [
    {
      key: "person",
      header: "Person",
      sortable: true,
      cell: (grant) => (
        <>
          {grant.name || grant.email}
          {grant.name ? <span className="sub">{grant.email}</span> : null}
        </>
      ),
    },
    {
      key: "role",
      header: "Role",
      sortable: true,
      phone: "key",
      cell: (grant) =>
        GRANTABLE_ROLE_LABELS[grant.role as keyof typeof GRANTABLE_ROLE_LABELS]?.one ?? grant.role,
    },
    {
      key: "granted",
      header: "Added",
      sortable: true,
      drop: 1,
      cell: (grant) => formatDate(grant.createdAt, DATE_MEDIUM),
    },
  ];

  return (
    <AdminPage
      title="Roles"
      edition={edition}
      actions={
        <PanelButton panel={add} primary>
          Add Person
        </PanelButton>
      }
    >
      <FormStatus status={status} />

      <AddPanel open={add.open} title="Add Person" id="add-role">
        <AdminForm
          intent="grant"
          submit="Add Role"
          busy="Adding..."
          onCancel={add.hide}
          errors={errors}
          post={actionData}
        >
          <FormSection>
            <PersonField editionId={edition.id} error={errorFor(errors, "email")} />
            <Field label="Role" id="role">
              <NativeSelect
                id="role"
                name="role"
                defaultValue="reviewer"
                options={roles.map((role) => ({
                  value: role,
                  label: GRANTABLE_ROLE_LABELS[role].one,
                }))}
              />
            </Field>
          </FormSection>
        </AdminForm>
      </AddPanel>

      <AdminList
        base={`/admin/editions/${edition.id}/roles`}
        spec={spec}
        view={list}
        columns={columns}
        caption="People with a role on this meeting"
        noun="people"
        searchLabel="Search People"
        rowName={(grant) => grant.name || grant.email}
        rowAction={(grant) => {
          const role = GRANTABLE_ROLE_LABELS[grant.role as keyof typeof GRANTABLE_ROLE_LABELS];
          const who = grant.name || grant.email;
          return (
            <ConfirmForm
              intent="revoke"
              fields={{ userId: grant.userId, role: grant.role }}
              variant="default"
              confirm={{
                title: `Remove ${who} as ${role?.one ?? grant.role}?`,
                body: [
                  `${who} loses the ${(role?.one ?? grant.role).toLowerCase()} role for this meeting. Any other role they hold stays, and their account is not deleted.`,
                ],
                action: "Remove Role",
              }}
            >
              Remove
              <span className="cap-sr-only">
                {" "}
                {who} as {role?.one ?? grant.role}
              </span>
            </ConfirmForm>
          );
        }}
        empty={<Empty kind="nothing-yet" title="Nobody has a role on this meeting yet." />}
      />
    </AdminPage>
  );
}
