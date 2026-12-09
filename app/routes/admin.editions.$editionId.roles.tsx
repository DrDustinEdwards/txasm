import { Field, TextField } from "capsomer/react/field";
import { notifyRole } from "~/lib/notify.server";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { NativeSelect } from "capsomer/react/select-native";
import { data, useActionData } from "react-router";
import { ConfirmForm } from "~/components/confirm-form";
import { IntentForm, useResetKey } from "~/components/intent-form";
import { GRANTABLE_ROLE_LABELS } from "~/lib/vocab";
import { Panel } from "capsomer/react/panel";
import { Text } from "capsomer/react/text";
import { AdminPage } from "~/components/admin-page";
import type { Route } from "./+types/admin.editions.$editionId.roles";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin, requireAdminEdition } from "~/lib/auth.server";
import { getDataAccess, GRANTABLE_ROLES, type GrantableRole } from "~/lib/data-access";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Roles"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireAdminEdition(request, params.editionId);
  const grants = await da.roles.listForEdition(actor, params.editionId);
  // The grantable roles, sent from here so the page never imports the data layer.
  return { edition, grants, roles: [...GRANTABLE_ROLES] };
}

const isGrantable = (role: string): role is GrantableRole =>
  (GRANTABLE_ROLES as readonly string[]).includes(role);

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireAdmin(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");

  try {
    if (intent === "revoke") {
      const userId = String(form.get("userId") ?? "");
      const role = String(form.get("role") ?? "");
      if (!userId || !isGrantable(role)) return data({ error: "Unknown role." }, { status: 400 });
      await da.roles.revoke(actor, { editionId: params.editionId, userId, role });
      return { ok: `${GRANTABLE_ROLE_LABELS[role].one} removed.` };
    }

    if (intent === "grant") {
      const email = String(form.get("email") ?? "");
      const role = String(form.get("role") ?? "");
      if (!isGrantable(role)) {
        return {
          error: `Choose ${GRANTABLE_ROLES.map((r) => GRANTABLE_ROLE_LABELS[r].one.toLowerCase()).join(", ")}.`,
        };
      }
      await da.roles.grant(actor, { editionId: params.editionId, email, role });
      await notifyRole(env, { editionId: params.editionId, email, role });
      return { ok: `${GRANTABLE_ROLE_LABELS[role].one} added.`, added: true };
    }
  } catch (error) {
    return formError(error);
  }

  return data({ error: "Unknown action." }, { status: 400 });
}

export default function EditionRoles({ loaderData }: Route.ComponentProps) {
  const { edition, grants, roles } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const addKey = useResetKey(actionData, !!actionData && "added" in actionData);

  return (
    <AdminPage title="Roles" edition={edition}>
      <FormStatus status={status} />

      <div className="cap-grid" data-cols="3">
        {roles.map((role) => (
          <RoleList
            key={role}
            title={GRANTABLE_ROLE_LABELS[role].many}
            empty={`No ${GRANTABLE_ROLE_LABELS[role].many.toLowerCase()} yet.`}
            grants={grants.filter((g) => g.role === role)}
          />
        ))}
      </div>

      <Panel title="Add a Person" id="add-role">
        <IntentForm key={addKey} intent="grant" submit="Add role" busy="Adding...">
          <div className="cap-grid" data-cols="2">
            <TextField
              id="email"
              label="Email"
              name="email"
              type="email"
              required
              autoComplete="off"
              placeholder="person@university.edu"
            />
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
          </div>
        </IntentForm>
      </Panel>
    </AdminPage>
  );
}

function RoleList({
  title,
  empty,
  grants,
}: {
  title: string;
  empty: string;
  grants: Array<{
    userId: string;
    role: string;
    name: string | null;
    email: string;
  }>;
}) {
  return (
    <Panel title={title} count={grants.length} level={2} size="sm">
      {grants.length === 0 ? (
        <Text size="small" tone="muted">
          {empty}
        </Text>
      ) : (
        <ul className="divided">
          {grants.map((grant) => (
            <li key={`${grant.userId}-${grant.role}`} className="row-pad">
              <div className="cap-spread">
                <Stack gap={1}>
                  <strong>{grant.name || grant.email}</strong>
                  {grant.name ? (
                    <Text as="span" size="small" tone="muted">
                      {grant.email}
                    </Text>
                  ) : null}
                </Stack>
                <ConfirmForm
                  intent="revoke"
                  fields={{ userId: grant.userId, role: grant.role }}
                  label={`Remove ${grant.email} from ${title.toLowerCase()}`}
                  confirm={{
                    title: `Remove ${grant.name || grant.email} from ${title.toLowerCase()}?`,
                    action: "Remove role",
                  }}
                >
                  Remove
                </ConfirmForm>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
