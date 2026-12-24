import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Empty } from "capsomer/react/empty";
import { redirect, useActionData } from "react-router";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import type { Route } from "./+types/admin.editions.$editionId.registrations.new";
import { AdminAction } from "~/components/admin-action";
import { AdminForm } from "~/components/admin-form";
import { AdminPage } from "~/components/admin-page";
import { RegistrationFields } from "~/components/registration-fields";
import { requireRegistrations, requireRegistrationsEdition } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { errorFor, fieldErrorsOf } from "~/lib/field-errors";
import { FORM_LIMIT, formError } from "~/lib/form.server";
import { notifyRegistration } from "~/lib/notify.server";
import { parseRegistration } from "~/lib/registration-form.server";
import { pageTitle } from "~/lib/site-meta";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Add Registration"));
}

// An organizer registers someone at the desk, also after registration has closed: the public form's own fields and the
// same pricing. The new registration's page then records the check or cash and checks the person in.
export async function loader({ request, params }: Route.LoaderArgs) {
  const { da, edition } = await requireRegistrationsEdition(request, params.editionId);
  return { edition, fees: await da.registrationCategories.listOpen(edition.id) };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireRegistrations(request, params.editionId);
  const { env } = context.get(cloudflareContext);
  const input = parseRegistration(await readForm(request, FORM_LIMIT));
  try {
    const made = await getDataAccess(env).registrations.register(
      actor,
      params.editionId,
      input,
      Date.now(),
      { atDesk: true },
    );
    await notifyRegistration(env, made.id, "registered");
    return redirect(`/admin/editions/${params.editionId}/registrations/${made.id}`);
  } catch (error) {
    // A refused form comes back with what was typed, so nothing has to be entered again.
    return { ...formError(error), values: input };
  }
}

export default function AddRegistration({ loaderData }: Route.ComponentProps) {
  const { edition, fees } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const errors = fieldErrorsOf(actionData);
  const base = `/admin/editions/${edition.id}/registrations`;
  return (
    <AdminPage
      title="Add Registration"
      edition={edition}
      parent={{ label: "Registrations", href: base }}
    >
      <FormStatus status={status} />
      {fees.some((fee) => fee.kind === "attendance") ? (
        <AdminForm
          intent="register"
          submit="Add Registration"
          busy="Adding..."
          cancelTo={base}
          errors={errors}
          post={actionData}
        >
          <RegistrationFields
            fees={fees}
            typed={actionData?.values ?? null}
            error={(id) => errorFor(errors, id)}
            prefill={null}
          />
        </AdminForm>
      ) : (
        <Empty
          kind="nothing-yet"
          title="This meeting has no registration types yet."
          action={
            <AdminAction to={`/admin/editions/${edition.id}/categories`} button>
              Set The Fees
            </AdminAction>
          }
        />
      )}
    </AdminPage>
  );
}
