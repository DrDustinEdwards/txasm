import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Field, TextField } from "capsomer/react/field";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import { Panel } from "capsomer/react/panel";
import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { ButtonLink } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import "capsomer/disclosure.css";
import { Disclosure } from "capsomer/react/disclosure";
import { EditionPageHead } from "~/components/edition-page-head";
import { SortOrderField } from "~/components/sort-order-field";
import type { Route } from "./+types/admin.editions.$editionId.speakers";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireChair, requireChairEdition } from "~/lib/auth.server";
import { getDataAccess, type SpeakerRole } from "~/lib/data-access";
import { SPEAKER_ROLES, speakerRoleLabel } from "~/lib/vocab";
import { RichTextField } from "capsomer/react/rich-text-field";
import { BODY_TAGS } from "~/lib/richtext";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, parseSortOrder, FORM_LIMIT } from "~/lib/form.server";
import { confirmSubmit } from "capsomer/behavior/confirm-dialog";
import "capsomer/toolbar.css";
import "capsomer/rich-text-field.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Invited speakers"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const speakers = await da.invitedSpeakers.listForEdition(actor, params.editionId);
  return { edition, speakers };
}

function parseRole(value: FormDataEntryValue | null): SpeakerRole | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  return SPEAKER_ROLES.includes(raw as SpeakerRole) ? (raw as SpeakerRole) : null;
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

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireChair(request, params.editionId);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");
  const back = `/admin/editions/${params.editionId}/speakers`;

  try {
    if (intent === "remove") {
      const id = String(form.get("speakerId") ?? "");
      if (id) await da.invitedSpeakers.remove(actor, id);
      return redirect(back);
    }

    if (intent === "create") {
      await da.invitedSpeakers.create(actor, { editionId: params.editionId, ...readInput(form) });
      return redirect(back);
    }

    if (intent === "update") {
      await da.invitedSpeakers.update(actor, String(form.get("speakerId") ?? ""), readInput(form));
      return redirect(back);
    }
  } catch (error) {
    return formError(error);
  }

  return { error: "Unknown action." };
}

type Speaker = Route.ComponentProps["loaderData"]["speakers"][number];

function SpeakerFields({ speaker }: { speaker?: Speaker }) {
  const idBase = speaker ? speaker.id : "new";
  return (
    <div className="cap-grid" data-cols="2">
      <TextField
        id={`name-${idBase}`}
        label="Name"
        name="name"
        type="text"
        required
        defaultValue={speaker?.name ?? ""}
        placeholder="Dr. Jane Rivera"
      />
      <TextField
        id={`affiliation-${idBase}`}
        label="Affiliation"
        name="affiliation"
        type="text"
        defaultValue={speaker?.affiliation ?? ""}
        placeholder="University of Texas at Austin"
      />
      <Field label="Role" id={`role-${idBase}`}>
        <select name="role" defaultValue={speaker?.role ?? ""} className="cap-select">
          <option value="">No role set</option>
          {SPEAKER_ROLES.map((role) => (
            <option key={role} value={role}>
              {speakerRoleLabel(role)}
            </option>
          ))}
        </select>
      </Field>
      <SortOrderField id={`sort-${idBase}`} defaultValue={speaker?.sortOrder} />
      <div className="span-2">
        <TextField
          id={`talk-${idBase}`}
          label="Talk title"
          name="talkTitle"
          type="text"
          defaultValue={speaker?.talkTitle ?? ""}
        />
      </div>
      <div className="span-2">
        <RichTextField
          name="bio"
          label="Bio"
          tags={BODY_TAGS}
          lines="multi"
          initialHTML={speaker?.bio ?? ""}
        />
      </div>
    </div>
  );
}

export default function InvitedSpeakers({ loaderData }: Route.ComponentProps) {
  const { edition, speakers } = loaderData;
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const status = useActionStatus(actionData);

  return (
    <Stack gap={6}>
      <EditionPageHead
        title="Invited speakers"
        edition={edition}
        links={[{ to: `/admin/editions/${edition.id}/program`, label: "Program" }]}
      />
      <Text tone="muted">
        Keynotes and named lectures. Once added, a speaker can be placed in a session on the
        program.
      </Text>

      <FormStatus status={status} />

      {speakers.length === 0 ? (
        <Empty
          kind="nothing-yet"
          title="No invited speakers yet."
          action={<ButtonLink to="#add-speaker">Add a speaker</ButtonLink>}
        />
      ) : (
        <ul className="divided" aria-label="Invited speakers">
          {speakers.map((speaker) => (
            <li key={speaker.id} className="row-pad">
              <Stack gap={2}>
                <div className="cap-spread">
                  <Stack gap={1}>
                    <span className="cap-cluster">
                      <strong>{speaker.name}</strong>
                      {speaker.role ? (
                        <Pill tone="info">{speakerRoleLabel(speaker.role)}</Pill>
                      ) : null}
                    </span>
                    {speaker.affiliation ? (
                      <Text as="span" size="small" tone="muted">
                        {speaker.affiliation}
                      </Text>
                    ) : null}
                    {speaker.talkTitle ? (
                      <Text as="span" size="small">
                        {speaker.talkTitle}
                      </Text>
                    ) : null}
                  </Stack>
                  <Form method="post">
                    <input type="hidden" name="intent" value="remove" />
                    <input type="hidden" name="speakerId" value={speaker.id} />
                    <button
                      type="submit"
                      onClick={(e) =>
                        confirmSubmit(e, {
                          title: `Remove ${speaker.name}?`,
                          action: "Remove speaker",
                        })
                      }
                      className="cap-btn"
                      data-variant="danger"
                      data-size="sm"
                    >
                      Remove<span className="cap-sr-only"> {speaker.name}</span>
                    </button>
                  </Form>
                </div>

                <Disclosure summary="Edit speaker" size="sm" marker="triangle">
                  <Stack as={Form} method="post" noValidate gap={4}>
                    <input type="hidden" name="intent" value="update" />
                    <input type="hidden" name="speakerId" value={speaker.id} />
                    <SpeakerFields speaker={speaker} />
                    <div className="cap-cluster">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="cap-btn"
                        data-size="sm"
                      >
                        Save speaker
                      </button>
                    </div>
                  </Stack>
                </Disclosure>
              </Stack>
            </li>
          ))}
        </ul>
      )}

      <Panel title="Add a speaker" id="add-speaker">
        <Stack as={Form} method="post" noValidate>
          <input type="hidden" name="intent" value="create" />
          <SpeakerFields />
          <div className="cap-cluster">
            <button type="submit" disabled={submitting} className="cap-btn" data-variant="primary">
              {submitting ? "Adding..." : "Add speaker"}
            </button>
          </div>
        </Stack>
      </Panel>
    </Stack>
  );
}
