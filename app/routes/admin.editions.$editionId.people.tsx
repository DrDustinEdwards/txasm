import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Panel } from "capsomer/react/panel";
import { ButtonLink, Link } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { TextField } from "capsomer/react/field";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import { EditionPageHead } from "~/components/edition-page-head";
import { SortOrderField } from "~/components/sort-order-field";
import type { Route } from "./+types/admin.editions.$editionId.people";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { forbidden, requireChair, requireChairEdition } from "~/lib/auth.server";
import { ForbiddenError, getDataAccess, isAdmin } from "~/lib/data-access";
import { formError, FORM_LIMIT, parseSortOrder } from "~/lib/form.server";
import { MEETING_ROLES, MEETING_ROLE_LABELS, type MeetingRole } from "~/lib/vocab";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Who served"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const rows = await da.meetingRoles.listForEdition(actor, edition.id);
  const editId = new URL(request.url).searchParams.get("edit");
  return {
    edition,
    rows,
    editing: rows.find((row) => row.id === editId) ?? null,
    admin: isAdmin(actor),
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireChair(request, params.editionId);
  const { meetingRoles } = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const text = (key: string) => String(form.get(key) ?? "");
  const id = text("id");
  const intent = text("intent");
  try {
    if (intent === "save") {
      const input = {
        role: text("role") as MeetingRole,
        name: text("name"),
        institution: text("institution"),
        email: text("email"),
        note: text("note"),
        sortOrder: parseSortOrder(form.get("sortOrder")),
      };
      if (id) await meetingRoles.update(actor, id, input);
      else await meetingRoles.create(actor, params.editionId, input);
    } else if (intent === "remove") {
      await meetingRoles.remove(actor, id);
    } else if (intent === "giveAccess" || intent === "removeAccess") {
      // Access is a grant, made by the roles layer and only for an admin.
      await meetingRoles.setAccess(actor, id, intent === "giveAccess");
      return { ok: intent === "giveAccess" ? "Access given." : "Access removed." };
    } else {
      return { error: "Unknown action." };
    }
  } catch (error) {
    if (error instanceof ForbiddenError) throw forbidden(request, "admin");
    return formError(error);
  }
  return redirect(`/admin/editions/${params.editionId}/people`);
}

type Row = Route.ComponentProps["loaderData"]["rows"][number];

function RowButton({
  id,
  intent,
  label,
  subject,
}: {
  id: string;
  intent: string;
  label: string;
  subject?: string;
}) {
  return (
    <Form method="post">
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        name="intent"
        value={intent}
        className="cap-btn"
        data-variant="link"
        data-size="sm"
      >
        {label}
        {subject ? <span className="cap-sr-only"> {subject}</span> : null}
      </button>
    </Form>
  );
}

// Whether the account under the row's email may act on the site, and the one button that changes it.
function Access({ row }: { row: Row }) {
  const { grant, state } = row.access;
  if (!grant) return null;
  if (state === "noEmail") {
    return (
      <Text size="small" tone="muted">
        Add an email to give {grant} access.
      </Text>
    );
  }
  if (state === "noAccount") {
    return (
      <Text size="small" tone="muted">
        No account under this email yet. Ask them to sign in once, then give {grant} access.
      </Text>
    );
  }
  return (
    <RowButton
      id={row.id}
      intent={state === "on" ? "removeAccess" : "giveAccess"}
      label={
        state === "on"
          ? `Remove ${grant} access from ${row.name}`
          : `Give ${row.name} ${grant} access`
      }
    />
  );
}

export default function EditionPeople({ loaderData }: Route.ComponentProps) {
  const { edition, rows, editing, admin } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const submitting = useNavigation().state === "submitting";
  const here = `/admin/editions/${edition.id}/people`;

  return (
    <Stack gap={7}>
      <EditionPageHead title="Who served" edition={edition}>
        <Text size="small" tone="muted">
          The record of who helped run this meeting. A name stays as you type it. An email already
          on file links the line to that person; other lines are linked by name on the People page.
          None of this is shown publicly.
        </Text>
      </EditionPageHead>

      <FormStatus status={status} />

      {rows.length === 0 ? (
        <Empty kind="nothing-yet" title="Nobody is listed yet. Add the first person below." />
      ) : (
        <ul className="divided" aria-label="Who served">
          {rows.map((row) => (
            <li key={row.id} className="row-pad">
              <Stack gap={2}>
                <div className="cap-spread">
                  <Stack gap={1}>
                    <strong>{row.name}</strong>
                    <Text as="span" size="small">
                      {MEETING_ROLE_LABELS[row.role]}
                      {row.note ? `, ${row.note}` : ""}
                    </Text>
                    {row.institution || row.email ? (
                      <Text as="span" size="small" tone="muted">
                        {[row.institution, row.email].filter(Boolean).join(" \u00b7 ")}
                      </Text>
                    ) : null}
                  </Stack>
                  <span className="cap-cluster" data-justify="end">
                    {row.personId ? (
                      <Pill tone="ok" href={admin ? `/admin/people/${row.personId}` : undefined}>
                        Linked to a person
                      </Pill>
                    ) : (
                      <Pill tone="muted">Not linked</Pill>
                    )}
                    {admin && row.access.state === "on" ? (
                      <Pill tone="info">Has {row.access.grant} access</Pill>
                    ) : null}
                  </span>
                </div>
                <div className="cap-cluster">
                  <ButtonLink to={`${here}?edit=${row.id}`} size="sm">
                    Edit<span className="cap-sr-only"> {row.name}</span>
                  </ButtonLink>
                  {admin ? <Access row={row} /> : null}
                  <RowButton id={row.id} intent="remove" label="Remove" subject={row.name} />
                </div>
              </Stack>
            </li>
          ))}
        </ul>
      )}

      <Panel title={editing ? `Edit ${editing.name}` : "Add a person"}>
        {/* The key empties the fields when the page moves between adding and editing. */}
        <Stack as={Form} method="post" noValidate key={editing?.id ?? "new"}>
          <input type="hidden" name="intent" value="save" />
          <input type="hidden" name="id" value={editing?.id ?? ""} />
          <div className="cap-grid" data-cols="2">
            <Stack gap={2}>
              <label htmlFor="role" className="cap-field-label">
                Role
              </label>
              <select
                id="role"
                name="role"
                defaultValue={editing?.role ?? "organizer"}
                className="cap-select"
              >
                {MEETING_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {MEETING_ROLE_LABELS[role]}
                  </option>
                ))}
              </select>
            </Stack>
            <TextField
              id="name"
              label="Name, as it should be printed"
              name="name"
              required
              defaultValue={editing?.name ?? ""}
            />
          </div>
          <div className="cap-grid" data-cols="2">
            <TextField
              id="institution"
              label="Institution"
              name="institution"
              defaultValue={editing?.institution ?? ""}
            />
            <TextField
              id="email"
              label="Email"
              name="email"
              type="email"
              autoComplete="off"
              defaultValue={editing?.email ?? ""}
              help="Links this line to the person. Access is given to the account under it."
            />
          </div>
          <div className="cap-grid" data-cols="2">
            <TextField
              id="note"
              label="Note"
              name="note"
              defaultValue={editing?.note ?? ""}
              help="A session title, for example."
            />
            <SortOrderField
              id="sortOrder"
              defaultValue={editing?.sortOrder ?? 0}
              label="Position in the list"
            />
          </div>
          <div className="cap-cluster">
            <button type="submit" disabled={submitting} className="cap-btn" data-variant="primary">
              {editing ? "Save" : "Add"}
            </button>
            {editing ? <Link to={here}>Cancel</Link> : null}
          </div>
        </Stack>
      </Panel>
    </Stack>
  );
}
