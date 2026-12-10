import { redirect, useActionData } from "react-router";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Field, TextField } from "capsomer/react/field";
import { NativeSelect } from "capsomer/react/select-native";
import { Text } from "capsomer/react/text";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import type { Route } from "./+types/admin.awards.$slug.recipients.$recipientId";
import { AdminForm } from "~/components/admin-form";
import { AdminPage } from "~/components/admin-page";
import { ConfirmForm } from "~/components/confirm-form";
import { DangerSection, FieldPair, FormSection } from "~/components/form-layout";
import { SortOrderField } from "~/components/sort-order-field";
import { requireFields } from "~/lib/admin-form.server";
import { refuse, requireArea } from "~/lib/auth.server";
import { NotFoundError, getDataAccess } from "~/lib/data-access";
import { errorFor, fieldErrorsOf } from "~/lib/field-errors";
import { formError, optionalId, parseSortOrder, FORM_LIMIT } from "~/lib/form.server";
import { pageTitle } from "~/lib/site-meta";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Award Recipient"));
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { actor } = await requireArea(request, "awards");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const { award } = await da.awards.getBySlug(params.slug);
  const editions = (await da.editions.list(actor)).map((e) => ({ id: e.id, name: e.name }));
  const head = { award: { name: award.name, slug: award.slug }, editions };
  if (params.recipientId === "new") return { ...head, recipient: null };
  const recipient = (await da.awardRecipients.listForAward(award.id)).find(
    (row) => row.id === params.recipientId,
  );
  if (!recipient) refuse(new NotFoundError("Not found"), request, "recipient");
  return { ...head, recipient };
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
  const { actor } = await requireArea(request, "awards");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");
  const back = `/admin/awards/${params.slug}`;
  try {
    const { award } = await da.awards.getBySlug(params.slug);
    // The recipient must be one of this award's: an id from another award is not found here.
    if (params.recipientId !== "new") {
      const own = (await da.awardRecipients.listForAward(award.id)).some(
        (row) => row.id === params.recipientId,
      );
      if (!own) throw new NotFoundError("Not found");
    }
    if (intent === "remove") {
      await da.awardRecipients.remove(actor, params.recipientId);
      return redirect(back);
    }
    requireFields(form, { personName: "the recipient's name", year: "the year" });
    if (params.recipientId === "new") {
      await da.awardRecipients.create(actor, { awardId: award.id, ...readInput(form) });
    } else {
      await da.awardRecipients.update(actor, params.recipientId, readInput(form));
    }
  } catch (error) {
    return formError(error);
  }
  return redirect(back);
}

export default function AdminAwardRecipient({ loaderData }: Route.ComponentProps) {
  const { award, recipient, editions } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const errors = fieldErrorsOf(actionData);
  const back = `/admin/awards/${award.slug}`;
  return (
    <AdminPage
      title={recipient ? recipient.personName : "Add Recipient"}
      crumbs={[
        { label: "Awards", href: "/admin/awards" },
        { label: award.name, href: back },
      ]}
    >
      <FormStatus status={status} />

      <AdminForm
        intent={recipient ? "update" : "create"}
        submit={recipient ? "Save Changes" : "Add Recipient"}
        busy={recipient ? "Saving..." : "Adding..."}
        cancelTo={back}
        errors={errors}
        post={actionData}
        sticky
      >
        <FormSection title="Recipient">
          <TextField
            id="personName"
            label="Recipient Name"
            name="personName"
            type="text"
            required
            defaultValue={recipient?.personName ?? ""}
            error={errorFor(errors, "personName")}
          />
          <FieldPair>
            <TextField
              id="year"
              label="Year"
              name="year"
              type="text"
              required
              help="A year or a school year, such as 2025-26."
              defaultValue={recipient?.year ?? ""}
              error={errorFor(errors, "year")}
            />
            <TextField
              id="placement"
              label="Placement"
              name="placement"
              type="text"
              defaultValue={recipient?.placement ?? ""}
            />
          </FieldPair>
          <TextField
            id="category"
            label="Category"
            name="category"
            type="text"
            defaultValue={recipient?.category ?? ""}
          />
        </FormSection>

        <FormSection title="School and Mentor">
          <TextField
            id="institution"
            label="Institution"
            name="institution"
            type="text"
            defaultValue={recipient?.institution ?? ""}
          />
          <TextField
            id="mentor"
            label="Mentor"
            name="mentor"
            type="text"
            defaultValue={recipient?.mentor ?? ""}
          />
        </FormSection>

        <FormSection title="Meeting and Order">
          <Field label="Meeting" id="editionId">
            <NativeSelect
              id="editionId"
              name="editionId"
              defaultValue={recipient?.editionId ?? ""}
              options={[
                { value: "", label: "Not Linked to a Meeting" },
                ...editions.map((edition) => ({ value: edition.id, label: edition.name })),
              ]}
            />
          </Field>
          <SortOrderField
            id="sortOrder"
            defaultValue={recipient?.sortOrder}
            help="Recipients are listed lowest number first."
          />
        </FormSection>
      </AdminForm>

      {recipient ? (
        <DangerSection title="Remove This Recipient">
          <Text size="small" tone="muted">
            Removing {recipient.personName} takes them off {award.name}. It cannot be undone.
          </Text>
          <div>
            <ConfirmForm
              intent="remove"
              fields={{}}
              variant="default"
              confirm={{
                title: `Remove ${recipient.personName}?`,
                body: [
                  `${recipient.personName} comes off the ${award.name} recipients. This cannot be undone.`,
                ],
                action: "Remove Recipient",
              }}
            >
              Remove Recipient
            </ConfirmForm>
          </div>
        </DangerSection>
      ) : null}
    </AdminPage>
  );
}
