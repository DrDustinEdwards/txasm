import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { TextField } from "capsomer/react/field";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import { capitalize } from "@drdustinedwards/site-helpers/text";
import { Panel } from "capsomer/react/panel";
import { Text } from "capsomer/react/text";
import { EditionPageHead } from "~/components/edition-page-head";
import type { Route } from "./+types/admin.editions.$editionId.roles";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin } from "~/lib/auth.server";
import { getDataAccess, GRANTABLE_ROLES, type GrantableRole } from "~/lib/data-access";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Chairs, reviewers and judges"));
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireAdmin(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const edition = await da.editions.getById(actor, params.editionId);
  const grants = await da.roles.listForEdition(actor, params.editionId);
  return { edition, grants };
}

const isGrantable = (role: string): role is GrantableRole =>
  (GRANTABLE_ROLES as readonly string[]).includes(role);

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");
  const back = `/admin/editions/${params.editionId}/roles`;

  try {
    if (intent === "revoke") {
      const userId = String(form.get("userId") ?? "");
      const role = String(form.get("role") ?? "");
      if (userId && isGrantable(role)) {
        await da.roles.revoke(actor, { editionId: params.editionId, userId, role });
      }
      return redirect(back);
    }

    if (intent === "grant") {
      const email = String(form.get("email") ?? "");
      const role = String(form.get("role") ?? "");
      if (!isGrantable(role)) {
        return { error: "Choose chair, reviewer or judge." };
      }
      await da.roles.grant(actor, { editionId: params.editionId, email, role });
      return redirect(back);
    }
  } catch (error) {
    return formError(error);
  }

  return { error: "Unknown action." };
}

export default function EditionRoles({ loaderData }: Route.ComponentProps) {
  const { edition, grants } = loaderData;
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const status = useActionStatus(actionData);

  const chairs = grants.filter((g) => g.role === "chair");
  const reviewers = grants.filter((g) => g.role === "reviewer");
  const judges = grants.filter((g) => g.role === "judge");

  return (
    <Stack gap={6}>
      <EditionPageHead
        title="Chairs, reviewers and judges"
        edition={edition}
        links={[
          { to: `/admin/editions/${edition.id}/review`, label: "Assign reviewers" },
          { to: `/admin/editions/${edition.id}/judging`, label: "Student award judging" },
        ]}
      />
      <Text tone="muted">
        Chairs run this meeting, reviewers score abstracts and judges score student talks. Roles
        apply to this meeting only.
      </Text>

      <FormStatus status={status} />

      <Panel title="Add a person" id="add-role">
        <Stack as={Form} method="post" noValidate>
          <input type="hidden" name="intent" value="grant" />
          <div className="cap-grid" data-cols="2">
            <TextField
              id="email"
              label="Email"
              name="email"
              type="email"
              required
              autoComplete="off"
              placeholder="person@university.edu"
              help="They must have signed in once."
            />
            <Stack gap={2}>
              <label htmlFor="role" className="cap-field-label">
                Role
              </label>
              <select id="role" name="role" defaultValue="reviewer" className="cap-select">
                <option value="reviewer">Reviewer</option>
                <option value="chair">Chair</option>
                <option value="judge">Judge (student awards)</option>
              </select>
            </Stack>
          </div>
          <div className="cap-cluster">
            <button type="submit" disabled={submitting} className="cap-btn" data-variant="primary">
              {submitting ? "Adding..." : "Add role"}
            </button>
          </div>
        </Stack>
      </Panel>

      <div className="cap-grid" data-cols="3">
        <RoleList title="Chairs" empty="No chairs yet." grants={chairs} />
        <RoleList title="Reviewers" empty="No reviewers yet." grants={reviewers} />
        <RoleList title="Judges" empty="No judges yet." grants={judges} />
      </div>
    </Stack>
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
                <Form method="post">
                  <input type="hidden" name="intent" value="revoke" />
                  <input type="hidden" name="userId" value={grant.userId} />
                  <input type="hidden" name="role" value={grant.role} />
                  <button type="submit" className="cap-btn" data-variant="link" data-size="sm">
                    Remove{" "}
                    <span className="cap-sr-only">
                      {capitalize(grant.role)} {grant.email}
                    </span>
                  </button>
                </Form>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
