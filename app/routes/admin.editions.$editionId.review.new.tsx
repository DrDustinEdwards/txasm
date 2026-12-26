import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { FieldPair, FormSection } from "~/components/form-layout";
import { TextField } from "capsomer/react/field";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { ButtonLink } from "capsomer/react/link";
import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { redirect, useActionData } from "react-router";
import type { Route } from "./+types/admin.editions.$editionId.review.new";
import { AdminForm } from "~/components/admin-form";
import { AdminPage } from "~/components/admin-page";
import { ConfirmForm } from "~/components/confirm-form";
import { plainTitle } from "~/lib/a11y-names";
import { requireChairEdition, requireChairForm } from "~/lib/auth.server";
import { errorFor, fieldErrorsOf } from "~/lib/field-errors";
import { formError } from "~/lib/form.server";
import { pageTitle } from "~/lib/site-meta";
import "~/styles/admin-pages.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Add Abstract"));
}

// An organizer submits an abstract for its author: who it is for here, then the author's own form.
export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  return {
    edition,
    drafts: await da.abstracts.listEntered(actor, edition.id),
    // The form sends the organizer back here once it is submitted.
    submitted: new URL(request.url).searchParams.get("done") === "sent",
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const { actor, da, form, intent } = await requireChairForm(request, params.editionId);
  const field = (name: string) => String(form.get(name) ?? "");
  const values = {
    firstName: field("firstName"),
    lastName: field("lastName"),
    email: field("email"),
  };
  try {
    if (intent === "delete-draft") {
      await da.abstracts.deleteOwnDraft(actor, field("abstractId"));
      return { ok: "Draft deleted." };
    }
    if (intent !== "start") return { error: "Unknown action." };
    const id = await da.abstracts.createFor(actor, params.editionId, values);
    return redirect(`/abstracts/${id}/edit`);
  } catch (error) {
    // A refused form comes back with what was typed.
    return { ...formError(error), values };
  }
}

export default function AddAbstract({ loaderData }: Route.ComponentProps) {
  const { edition, drafts, submitted } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(
    actionData ??
      (submitted ? { ok: "The abstract was submitted and its author was emailed." } : undefined),
  );
  const errors = fieldErrorsOf(actionData);
  const typed = actionData && "values" in actionData ? actionData.values : undefined;
  const reviewers = `/admin/editions/${edition.id}/review`;
  return (
    <AdminPage
      title="Add Abstract"
      edition={edition}
      parent={{ label: "Reviewers", href: reviewers }}
    >
      <FormStatus status={status} />
      <AdminForm
        intent="start"
        submit="Write the Abstract"
        busy="Starting..."
        cancelTo={reviewers}
        errors={errors}
        post={actionData}
      >
        <FormSection
          title="Submitting Author"
          id="author"
          help="The abstract belongs to this person, who is emailed when you submit it and can sign in with this address to see it."
        >
          <FieldPair>
            <TextField
              id="firstName"
              name="firstName"
              label="First Name"
              required
              maxLength={100}
              defaultValue={typed?.firstName}
              error={errorFor(errors, "firstName")}
            />
            <TextField
              id="lastName"
              name="lastName"
              label="Last Name"
              required
              maxLength={100}
              defaultValue={typed?.lastName}
              error={errorFor(errors, "lastName")}
            />
          </FieldPair>
          <TextField
            id="email"
            name="email"
            type="email"
            label="Email"
            required
            autoComplete="off"
            defaultValue={typed?.email}
            error={errorFor(errors, "email")}
          />
        </FormSection>
      </AdminForm>
      {drafts.length > 0 ? (
        <Stack as="section" gap={3} aria-labelledby="drafts">
          <Title as="h2" size={4} id="drafts">
            Not Submitted Yet
          </Title>
          <ul className="divided">
            {drafts.map((draft) => (
              <li key={draft.id} className="row-pad">
                <div className="cap-spread">
                  <div>
                    {plainTitle(draft.title, "Untitled abstract")}
                    <Text size="small" tone="muted">
                      {draft.name ? `${draft.name}, ${draft.email}` : draft.email}
                    </Text>
                  </div>
                  <span className="cap-cluster">
                    <ButtonLink to={`/abstracts/${draft.id}/edit`} size="sm">
                      Continue
                      <span className="cap-sr-only"> the abstract of {draft.name}</span>
                    </ButtonLink>
                    <ConfirmForm
                      intent="delete-draft"
                      fields={{ abstractId: draft.id }}
                      label={`Delete the draft of ${draft.name}`}
                      confirm={{
                        title: `Delete the draft of ${draft.name || draft.email}?`,
                        action: "Delete Draft",
                      }}
                    >
                      Delete
                    </ConfirmForm>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </Stack>
      ) : null}
    </AdminPage>
  );
}
