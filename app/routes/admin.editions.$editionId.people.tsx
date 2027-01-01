import { Field } from "capsomer/react/field";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { TextField } from "capsomer/react/field";
import { redirect, useActionData } from "react-router";
import { PLAIN_SPEC, plainView } from "capsomer/behavior/admin-list";
import { AdminForm } from "~/components/admin-form";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import {
  AddPanel,
  FormSection,
  PanelButton,
  useAddPanel,
  useEditPanels,
} from "~/components/form-layout";
import { EditToggle } from "~/components/row-edit";
import { AdminPage } from "~/components/admin-page";
import { SortOrderField } from "~/components/sort-order-field";
import { ConfirmForm, RowAction } from "~/components/confirm-form";
import type { Route } from "./+types/admin.editions.$editionId.people";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { forbidden, requireChair, requireChairEdition } from "~/lib/auth.server";
import { ForbiddenError, getDataAccess, isAdmin } from "~/lib/data-access";
import { formError, FORM_LIMIT, parseSortOrder } from "~/lib/form.server";
import { joinMeta } from "~/lib/format";
import { MEETING_ROLES, MEETING_ROLE_LABELS, type MeetingRole } from "~/lib/vocab";
import { NativeSelect } from "capsomer/react/select-native";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Who Served"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const rows = await da.meetingRoles.listForEdition(actor, edition.id);
  return {
    edition,
    rows,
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
      await meetingRoles.setAccess(actor, id, intent === "giveAccess", {
        email: text("email"),
        role: text("role"),
      });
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
    <RowAction
      intent={state === "on" ? "removeAccess" : "giveAccess"}
      fields={{ id: row.id, email: row.email ?? "", role: row.role }}
    >
      {state === "on"
        ? `Remove ${grant} access from ${row.name}`
        : `Give ${row.name} ${grant} access`}
    </RowAction>
  );
}

/** The fields of one entry: the same to add a person and to change one. */
function PersonFields({ row }: { row?: Row }) {
  const id = row?.id ?? "new";
  return (
    <FormSection>
      <Field label="Role" id={`role-${id}`}>
        <NativeSelect
          name="role"
          defaultValue={row?.role ?? "organizer"}
          // Speakers and moderators are entered on the program's pages; a row already here keeps its role.
          options={MEETING_ROLES.filter(
            (role) => (role !== "speaker" && role !== "moderator") || role === row?.role,
          ).map((role) => ({
            value: role,
            label: MEETING_ROLE_LABELS[role],
          }))}
        />
      </Field>
      <TextField
        id={`name-${id}`}
        label="Name as Printed"
        name="name"
        required
        defaultValue={row?.name ?? ""}
      />
      <TextField
        id={`institution-${id}`}
        label="Institution"
        name="institution"
        defaultValue={row?.institution ?? ""}
      />
      <TextField
        id={`email-${id}`}
        label="Email"
        name="email"
        type="email"
        autoComplete="off"
        defaultValue={row?.email ?? ""}
      />
      <TextField id={`note-${id}`} label="Note" name="note" defaultValue={row?.note ?? ""} />
      <SortOrderField id={`sort-${id}`} defaultValue={row?.sortOrder} />
    </FormSection>
  );
}

export default function EditionPeople({ loaderData }: Route.ComponentProps) {
  const { edition, rows, admin } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const { open, toggle } = useEditPanels(actionData);
  const add = useAddPanel(actionData, "save");

  const columns: AdminListColumn<Row>[] = [
    {
      key: "name",
      header: "Name",
      cell: (row) => (
        <>
          {row.name}
          {row.institution || row.email ? (
            <span className="sub">{joinMeta([row.institution, row.email])}</span>
          ) : null}
        </>
      ),
    },
    {
      key: "role",
      header: "Role",
      phone: "key",
      cell: (row) => (
        <>
          {MEETING_ROLE_LABELS[row.role]}
          {row.note ? <span className="sub">{row.note}</span> : null}
        </>
      ),
    },
    {
      key: "person",
      header: "Person on File",
      phone: "status",
      cell: (row) =>
        row.personId ? (
          <Pill tone="ok" href={admin ? `/admin/people/${row.personId}` : undefined}>
            Linked
          </Pill>
        ) : (
          <Pill tone="muted">Not Linked</Pill>
        ),
    },
    ...(admin
      ? [
          {
            key: "access",
            header: "Access",
            drop: 1 as const,
            cell: (row: Row) =>
              row.access.state === "on" ? <Pill tone="info">Has Access</Pill> : "–",
          },
        ]
      : []),
  ];

  return (
    <AdminPage
      title="Who Served"
      edition={edition}
      actions={
        <PanelButton panel={add} primary>
          Add Person
        </PanelButton>
      }
    >
      <FormStatus status={status} />
      <Text tone="muted">
        The organizers, hosts, chairs, reviewers, and judges of this meeting. Speakers and
        moderators come from Speakers and Program.
      </Text>

      <AddPanel open={add.open} title="Add Person" id="add-person">
        <AdminForm
          intent="save"
          submit="Add Person"
          busy="Adding..."
          onCancel={add.hide}
          post={actionData}
        >
          <PersonFields />
        </AdminForm>
      </AddPanel>

      <AdminList
        base={`/admin/editions/${edition.id}/people`}
        spec={PLAIN_SPEC}
        view={plainView(rows)}
        columns={columns}
        caption="Who served"
        noun="people"
        searchLabel="Search People"
        rowName={(row) => row.name}
        rowAction={(row) => (
          <EditToggle open={open.has(row.id)} onToggle={() => toggle(row.id)} subject={row.name} />
        )}
        rowDetail={(row) =>
          open.has(row.id) ? (
            <Stack gap={6}>
              <AdminForm
                intent="save"
                fields={{ id: row.id }}
                submit="Save Person"
                busy="Saving..."
                onCancel={() => toggle(row.id)}
                post={actionData}
              >
                <PersonFields row={row} />
              </AdminForm>
              <div className="cap-cluster">
                {admin ? <Access row={row} /> : null}
                <ConfirmForm
                  intent="remove"
                  fields={{ id: row.id }}
                  variant="default"
                  label={`Remove ${row.name}`}
                  confirm={{
                    title: `Remove ${row.name} from Who Served?`,
                    body: [
                      `${row.name} no longer shows as having served at this meeting, and the service comes off their record.`,
                    ],
                    action: "Remove Entry",
                  }}
                >
                  Remove
                </ConfirmForm>
              </div>
            </Stack>
          ) : null
        }
        empty={<Empty kind="nothing-yet" title="Nobody listed yet." />}
      />
    </AdminPage>
  );
}
