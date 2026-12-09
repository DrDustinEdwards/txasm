import { EditDisclosure } from "~/components/hidden-subject";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Check, Field, TextField } from "capsomer/react/field";
import { Text, Title } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { data, redirect, useActionData } from "react-router";
import { IntentForm, useResetKey } from "~/components/intent-form";
import { AwardTextFields } from "~/components/award-fields";
import { joinMeta } from "~/lib/format";
import { newestMeetingFirst } from "~/lib/vocab";
import { Panel } from "capsomer/react/panel";
import { Link } from "capsomer/react/link";
import { SortOrderField } from "~/components/sort-order-field";
import type { Route } from "./+types/admin.awards.$slug";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin } from "~/lib/auth.server";
import { getDataAccess, type AwardRecipientView } from "~/lib/data-access";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, optionalId, parseSortOrder, FORM_LIMIT } from "~/lib/form.server";
import { ConfirmForm } from "~/components/confirm-form";
import { NativeSelect } from "capsomer/react/select-native";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Manage Award"));
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const { award } = await da.awards.getBySlug(params.slug);
  const recipients = await da.awardRecipients.listForAward(award.id);
  const editionRows = await da.editions.list(actor);
  const editions = editionRows.sort(newestMeetingFirst).map((e) => ({ id: e.id, name: e.name }));
  return {
    award: {
      id: award.id,
      slug: award.slug,
      name: award.name,
      namesakeBio: award.namesakeBio,
      description: award.description,
      sortOrder: award.sortOrder,
      forStudents: award.forStudents,
    },
    recipients,
    editions,
  };
}

function readInput(form: FormData) {
  return {
    editionId: optionalId(form.get("editionId")),
    year: String(form.get("year") ?? ""),
    category: String(form.get("category") ?? ""),
    placement: String(form.get("placement") ?? ""),
    personName: String(form.get("personName") ?? ""),
    institution: String(form.get("institution") ?? ""),
    mentor: String(form.get("mentor") ?? ""),
    sortOrder: parseSortOrder(form.get("sortOrder")),
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");

  try {
    const { award } = await da.awards.getBySlug(params.slug);

    if (intent === "award-update") {
      const updated = await da.awards.update(actor, award.id, {
        name: String(form.get("name") ?? ""),
        slug: String(form.get("slug") ?? ""),
        namesakeBio: String(form.get("namesakeBio") ?? ""),
        description: String(form.get("description") ?? ""),
        sortOrder: parseSortOrder(form.get("sortOrder")),
        forStudents: form.get("forStudents") === "on",
      });
      return redirect(`/admin/awards/${updated?.slug ?? params.slug}`);
    }

    if (intent === "remove") {
      await da.awards.remove(actor, award.id);
      return redirect("/admin/awards");
    }

    if (intent === "recipient-remove") {
      await da.awardRecipients.remove(actor, String(form.get("recipientId") ?? ""));
      return { ok: "Recipient removed." };
    }

    if (intent === "recipient-create") {
      await da.awardRecipients.create(actor, { awardId: award.id, ...readInput(form) });
      return { ok: "Recipient added.", added: true };
    }

    if (intent === "recipient-update") {
      await da.awardRecipients.update(
        actor,
        String(form.get("recipientId") ?? ""),
        readInput(form),
      );
      return { ok: "Recipient saved." };
    }
  } catch (error) {
    return formError(error);
  }

  return data({ error: "Unknown action." }, { status: 400 });
}

type Edition = Route.ComponentProps["loaderData"]["editions"][number];

function RecipientFields({
  recipient,
  editions,
}: {
  recipient?: AwardRecipientView;
  editions: Edition[];
}) {
  const base = recipient ? recipient.id : "new";
  return (
    <div className="cap-grid" data-cols="2">
      <TextField
        id={`person-${base}`}
        label="Recipient name"
        name="personName"
        type="text"
        required
        defaultValue={recipient?.personName ?? ""}
      />
      <TextField
        id={`year-${base}`}
        label="Year"
        name="year"
        type="text"
        required
        placeholder="2025-26"
        defaultValue={recipient?.year ?? ""}
      />
      <TextField
        id={`institution-${base}`}
        label="Institution"
        name="institution"
        type="text"
        defaultValue={recipient?.institution ?? ""}
      />
      <TextField
        id={`mentor-${base}`}
        label="Mentor"
        name="mentor"
        type="text"
        defaultValue={recipient?.mentor ?? ""}
      />
      <TextField
        id={`category-${base}`}
        label="Category"
        name="category"
        type="text"
        placeholder="Molecular and Environmental"
        defaultValue={recipient?.category ?? ""}
      />
      <TextField
        id={`placement-${base}`}
        label="Placement"
        name="placement"
        type="text"
        placeholder="1st"
        defaultValue={recipient?.placement ?? ""}
      />
      <Field label="Meeting" id={`edition-${base}`}>
        <NativeSelect
          name="editionId"
          defaultValue={recipient?.editionId ?? ""}
          options={[
            { value: "", label: "Not linked to a meeting" },
            ...editions.map((edition) => ({ value: edition.id, label: edition.name })),
          ]}
        />
      </Field>
      <SortOrderField id={`sort-${base}`} defaultValue={recipient?.sortOrder} />
    </div>
  );
}

export default function AdminAwardDetail({ loaderData }: Route.ComponentProps) {
  const { award, recipients, editions } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const addKey = useResetKey(actionData, !!actionData && "added" in actionData);

  return (
    <AdminPage
      title={award.name}
      crumbs={[{ label: "Awards", href: "/admin/awards" }]}
      actions={<Link to={`/awards/${award.slug}`}>Public page</Link>}
      narrow
    >
      <FormStatus status={status} />

      <Panel title="Award Definition" headingId="definition-heading">
        <IntentForm intent="award-update" submit="Save definition">
          <AwardTextFields award={award} />
          <div className="short-field">
            <SortOrderField id="sortOrder" defaultValue={award.sortOrder} />
          </div>
          <Check
            name="forStudents"
            defaultChecked={award.forStudents}
            label="Student award (winners get no profile page)"
          />
        </IntentForm>
      </Panel>

      <Stack as="section" aria-labelledby="recipients-heading">
        <Title as="h2" size={4} id="recipients-heading">
          Recipients
        </Title>
        {recipients.length === 0 ? (
          <Empty kind="nothing-yet" title="No recipients yet." />
        ) : (
          <ul className="divided">
            {recipients.map((recipient) => (
              <li key={recipient.id} className="row-pad">
                <Stack gap={3}>
                  <div className="cap-spread">
                    <div className="cap-shrink">
                      <Text weight="strong">
                        {joinMeta([recipient.year, recipient.personName])}
                      </Text>
                      <Text size="small" tone="muted">
                        {joinMeta([
                          recipient.category,
                          recipient.placement,
                          recipient.institution,
                          recipient.mentor ? `Mentor: ${recipient.mentor}` : "",
                        ])}
                      </Text>
                    </div>
                    <ConfirmForm
                      intent="recipient-remove"
                      fields={{ recipientId: recipient.id }}
                      confirm={{
                        title: `Remove ${recipient.personName}?`,
                        action: "Remove recipient",
                      }}
                    >
                      Remove<span className="cap-sr-only"> {recipient.personName}</span>
                    </ConfirmForm>
                  </div>
                  <EditDisclosure label="Edit recipient" subject={recipient.personName}>
                    <IntentForm
                      intent="recipient-update"
                      fields={{ recipientId: recipient.id }}
                      submit="Save recipient"
                      size="sm"
                      gap={4}
                    >
                      <RecipientFields recipient={recipient} editions={editions} />
                    </IntentForm>
                  </EditDisclosure>
                </Stack>
              </li>
            ))}
          </ul>
        )}

        <Panel title="Add a Recipient" level={3} headingId="add-recipient-heading">
          <IntentForm
            key={addKey}
            intent="recipient-create"
            submit="Add recipient"
            busy="Adding..."
          >
            <RecipientFields editions={editions} />
          </IntentForm>
        </Panel>
      </Stack>

      <Panel title="Remove This Award" headingId="remove-heading">
        <Stack gap={3}>
          <p>Removes {award.name} and all its recipients. This cannot be undone.</p>
          <div>
            <ConfirmForm
              intent="remove"
              fields={{}}
              variant="danger"
              confirm={{
                title: `Remove ${award.name} and all its recipients?`,
                action: "Remove award",
              }}
            >
              Remove award
            </ConfirmForm>
          </div>
        </Stack>
      </Panel>
    </AdminPage>
  );
}
