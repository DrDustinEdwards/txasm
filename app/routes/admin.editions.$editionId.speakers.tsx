import { AdminForm } from "~/components/admin-form";
import { AddPanel, FormSection, useAddPanel, useEditPanels } from "~/components/form-layout";
import { fieldErrorsOf, errorFor, type FieldError } from "~/lib/field-errors";
import { requireFields } from "~/lib/admin-form.server";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Field, TextField } from "capsomer/react/field";
import { useActionData } from "react-router";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { AdminList, type ListColumn } from "~/components/list-view";
import { EditToggle } from "~/components/row-edit";
import { queryList, type ListSpec } from "~/lib/list-query";
import { AdminPage } from "~/components/admin-page";
import { SortOrderField } from "~/components/sort-order-field";
import type { Route } from "./+types/admin.editions.$editionId.speakers";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { requireChairEdition, requireChairForm } from "~/lib/auth.server";
import { ValidationError, type getDataAccess, type SpeakerRole } from "~/lib/data-access";
import { SPEAKER_ROLES, speakerRoleLabel } from "~/lib/vocab";
import { RichTextField } from "capsomer/react/rich-text-field";
import { BODY_TAGS } from "~/lib/richtext";
import { runAdminIntent, parseSortOrder } from "~/lib/form.server";
import "capsomer/toolbar.css";
import "capsomer/rich-text-field.css";
import { ConfirmForm } from "~/components/confirm-form";
import { NativeSelect } from "capsomer/react/select-native";

type Speaker = Awaited<
  ReturnType<ReturnType<typeof getDataAccess>["invitedSpeakers"]["listForEdition"]>
>[number];

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Speakers"));
}

/** The table's address: ?q=&role=&sort=&dir=&page=. */
const spec: ListSpec<Speaker> = {
  search: (row) => `${row.name} ${row.affiliation ?? ""} ${row.talkTitle ?? ""}`,
  filters: [
    {
      key: "role",
      label: "Role",
      options: [
        { value: "all", label: "All Roles", test: () => true },
        ...SPEAKER_ROLES.map((role) => ({
          value: role,
          label: speakerRoleLabel(role),
          test: (row: Speaker) => row.role === role,
        })),
        { value: "none", label: "No Role Set", test: (row: Speaker) => !row.role },
      ],
    },
  ],
  sorts: {
    order: (row) => row.sortOrder,
    name: (row) => row.name,
    role: (row) => (row.role ? speakerRoleLabel(row.role) : null),
    affiliation: (row) => row.affiliation,
  },
  sort: { key: "order", dir: "asc" },
  perPage: 30,
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const speakers = await da.invitedSpeakers.listForEdition(actor, params.editionId);
  const { matching: _matching, ...list } = queryList(speakers, new URL(request.url), spec);
  return { edition, list };
}

// Blank is "no role set"; anything else not on the list is a stale or forged form, refused rather than saved as blank.
function parseRole(value: FormDataEntryValue | null): SpeakerRole | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (!SPEAKER_ROLES.includes(raw as SpeakerRole)) {
    throw new ValidationError("Choose a role from the list.");
  }
  return raw as SpeakerRole;
}

function readInput(form: FormData) {
  return {
    name: String(form.get("name") ?? ""),
    affiliation: String(form.get("affiliation") ?? ""),
    role: parseRole(form.get("role")),
    talkTitle: String(form.get("talkTitle") ?? ""),
    bio: String(form.get("bio") ?? ""),
    sortOrder: parseSortOrder(form.get("sortOrder")),
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const { actor, da, form, intent } = await requireChairForm(request, params.editionId);
  const back = `/admin/editions/${params.editionId}/speakers`;

  const id = String(form.get("speakerId") ?? "");
  return runAdminIntent(intent, back, {
    remove: async () => (id ? da.invitedSpeakers.remove(actor, id) : undefined),
    create: () => {
      requireFields(form, { name: "the speaker's name" }, "-new");
      return da.invitedSpeakers.create(actor, { editionId: params.editionId, ...readInput(form) });
    },
    update: () => {
      requireFields(form, { name: "the speaker's name" }, `-${id}`);
      return da.invitedSpeakers.update(actor, id, readInput(form));
    },
  });
}

function SpeakerFields({ speaker, errors }: { speaker?: Speaker; errors: FieldError[] }) {
  const idBase = speaker ? speaker.id : "new";
  const nameId = `name-${idBase}`;
  return (
    <FormSection title="Speaker">
      <TextField
        id={nameId}
        label="Name"
        name="name"
        type="text"
        required
        defaultValue={speaker?.name ?? ""}
        error={errorFor(errors, nameId)}
      />
      <TextField
        id={`affiliation-${idBase}`}
        label="Affiliation"
        name="affiliation"
        type="text"
        defaultValue={speaker?.affiliation ?? ""}
      />
      <Field label="Role" id={`role-${idBase}`}>
        <NativeSelect
          name="role"
          defaultValue={speaker?.role ?? ""}
          options={[
            { value: "", label: "No Role Set" },
            ...SPEAKER_ROLES.map((role) => ({ value: role, label: speakerRoleLabel(role) })),
          ]}
        />
      </Field>
      <TextField
        id={`talk-${idBase}`}
        label="Talk Title"
        name="talkTitle"
        type="text"
        defaultValue={speaker?.talkTitle ?? ""}
      />
      <RichTextField
        name="bio"
        label="Bio"
        tags={BODY_TAGS}
        lines="multi"
        initialHTML={speaker?.bio ?? ""}
      />
      <SortOrderField
        id={`sort-${idBase}`}
        defaultValue={speaker?.sortOrder}
        help="Speakers are listed lowest number first."
      />
    </FormSection>
  );
}

export default function InvitedSpeakers({ loaderData }: Route.ComponentProps) {
  const { edition, list } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const { open, toggle } = useEditPanels(actionData);
  const add = useAddPanel(actionData);
  const errors = fieldErrorsOf(actionData);
  const base = `/admin/editions/${edition.id}/speakers`;

  const columns: ListColumn<Speaker>[] = [
    {
      key: "name",
      header: "Name",
      sortable: true,
      cell: (speaker) => (
        <>
          {speaker.name}
          <span className="sub phone-sub">{speaker.affiliation}</span>
        </>
      ),
    },
    {
      key: "affiliation",
      header: "Affiliation",
      sortable: true,
      drop: 2,
      cell: (speaker) => speaker.affiliation || "–",
    },
    {
      key: "talk",
      header: "Talk",
      drop: 1,
      cell: (speaker) => speaker.talkTitle || "–",
    },
    {
      key: "role",
      header: "Role",
      sortable: true,
      phone: "status",
      cell: (speaker) =>
        speaker.role ? <Pill tone="info">{speakerRoleLabel(speaker.role)}</Pill> : "–",
    },
  ];

  return (
    <AdminPage
      title="Speakers"
      edition={edition}
      actions={
        <button type="button" className="cap-btn" data-variant="primary" onClick={add.show}>
          Add Speaker
        </button>
      }
    >
      <FormStatus status={status} />

      <AddPanel open={add.open} title="Add Speaker" id="add-speaker">
        <AdminForm
          intent="create"
          submit="Add Speaker"
          busy="Adding..."
          onCancel={add.hide}
          errors={errors}
          scope="-new"
          post={actionData}
        >
          <SpeakerFields errors={errors} />
        </AdminForm>
      </AddPanel>

      <AdminList
        base={base}
        spec={spec}
        view={list}
        columns={columns}
        caption="Invited speakers"
        noun="speakers"
        searchLabel="Search Speakers"
        rowName={(speaker) => speaker.name}
        rowAction={(speaker) => (
          <EditToggle
            open={open.has(speaker.id)}
            onToggle={() => toggle(speaker.id)}
            subject={speaker.name}
          />
        )}
        rowDetail={(speaker) =>
          open.has(speaker.id) ? (
            <Stack gap={6}>
              <AdminForm
                intent="update"
                fields={{ speakerId: speaker.id }}
                submit="Save Speaker"
                busy="Saving..."
                onCancel={() => toggle(speaker.id)}
                errors={errors}
                scope={`-${speaker.id}`}
                post={actionData}
              >
                <SpeakerFields speaker={speaker} errors={errors} />
              </AdminForm>
              <div>
                <ConfirmForm
                  intent="remove"
                  fields={{ speakerId: speaker.id }}
                  variant="default"
                  confirm={{
                    title: `Remove ${speaker.name}?`,
                    body: [
                      "The speaker comes off this meeting's program and speaker list. Nothing else is changed.",
                    ],
                    action: "Remove Speaker",
                  }}
                >
                  Remove<span className="cap-sr-only"> {speaker.name}</span>
                </ConfirmForm>
              </div>
            </Stack>
          ) : null
        }
        empty={<Empty kind="nothing-yet" title="No invited speakers yet." />}
      />
    </AdminPage>
  );
}
