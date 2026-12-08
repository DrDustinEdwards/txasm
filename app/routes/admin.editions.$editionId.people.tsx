import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Panel } from "capsomer/react/panel";
import { Link } from "capsomer/react/link";
import { TextField } from "capsomer/react/field";
import { Table } from "capsomer/react/table";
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
import "capsomer/table.css";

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

function RowButton({ id, intent, label }: { id: string; intent: string; label: string }) {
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
      </button>
    </Form>
  );
}

// Whether the account under the row's email may act on the site, and the one button that changes it.
function Access({ row }: { row: Row }) {
  const { grant, state } = row.access;
  if (!grant) return null;
  if (state === "noEmail") return <Text size="small">Add an email to give {grant} access.</Text>;
  if (state === "noAccount") {
    return (
      <Text size="small">
        No account under this email yet. Ask them to sign in once, then give {grant} access.
      </Text>
    );
  }
  return (
    <Stack gap={2}>
      <Text size="small">{state === "on" ? `Has ${grant} access.` : `No ${grant} access.`}</Text>
      <RowButton
        id={row.id}
        intent={state === "on" ? "removeAccess" : "giveAccess"}
        label={
          state === "on"
            ? `Remove ${grant} access from ${row.name}`
            : `Give ${row.name} ${grant} access`
        }
      />
    </Stack>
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
        <p className="cap-muted">
          The record of who helped run this meeting. A name stays as you type it. An email already
          on file for a person links the line to them; other lines are linked by name when names are
          matched on the People page. None of this is shown publicly.
        </p>
      </EditionPageHead>

      <FormStatus status={status} />

      {rows.length === 0 ? (
        <p>Nobody is listed yet.</p>
      ) : (
        <Table caption="Who served" captionHidden>
          <thead>
            <tr>
              <th scope="col">Role</th>
              <th scope="col">Name</th>
              <th scope="col">Person</th>
              {admin ? <th scope="col">Access</th> : null}
              <th scope="col" className="cell-end">
                <span className="cap-sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>
                  {MEETING_ROLE_LABELS[row.role]}
                  {row.note ? (
                    <Text as="span" size="small" tone="muted">
                      <br />
                      {row.note}
                    </Text>
                  ) : null}
                </td>
                <td>
                  {row.name}
                  <br />
                  <Text as="span" size="small" tone="muted">
                    {[row.institution, row.email].filter(Boolean).join(" · ")}
                  </Text>
                </td>
                <td>
                  {!row.personId ? (
                    "Not linked"
                  ) : admin ? (
                    <Link to={`/admin/people/${row.personId}`}>Linked</Link>
                  ) : (
                    "Linked"
                  )}
                </td>
                {admin ? (
                  <td>
                    {/* A role with no grant behind it (judge, until its grant exists) shows nothing here. */}
                    <Access row={row} />
                  </td>
                ) : null}
                <td className="cell-end">
                  <div className="cap-cluster" data-justify="end">
                    <Link to={`${here}?edit=${row.id}`} className="strong">
                      Edit <span className="cap-sr-only">{row.name}</span>
                    </Link>
                    <RowButton id={row.id} intent="remove" label="Remove" />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      <Panel title={editing ? `Edit ${editing.name}` : "Add a person"}>
        {/* The key empties the fields when the page moves between adding and editing. */}
        <Stack as={Form} method="post" noValidate key={editing?.id ?? "new"}>
          <input type="hidden" name="intent" value="save" />
          <input type="hidden" name="id" value={editing?.id ?? ""} />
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
          <TextField
            id="institution"
            label="Institution (optional)"
            name="institution"
            defaultValue={editing?.institution ?? ""}
          />
          <TextField
            id="email"
            label="Email (optional)"
            name="email"
            type="email"
            autoComplete="off"
            defaultValue={editing?.email ?? ""}
            help="Links this line to the person, and is the account that access is given to."
          />
          <TextField
            id="note"
            label="Note (optional)"
            name="note"
            defaultValue={editing?.note ?? ""}
            help="A session title, for example."
          />
          <SortOrderField id="sortOrder" defaultValue={editing?.sortOrder ?? 0} label="Order" />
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
