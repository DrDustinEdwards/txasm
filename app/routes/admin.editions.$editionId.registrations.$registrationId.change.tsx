import { data, useActionData } from "react-router";
import { readForm } from "@dustinedwards/site-runtime/body";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import type { Route } from "./+types/admin.editions.$editionId.registrations.$registrationId.change";
import { pageTitle } from "~/lib/site-meta";
import { refuse, requireRegistrations, requireRegistrationsEdition } from "~/lib/auth.server";
import {
  DeadlinePassedError,
  getDataAccess,
  NotFoundError,
  ValidationError,
} from "~/lib/data-access";
import { FORM_LIMIT } from "~/lib/form.server";
import { runChange } from "~/lib/registration-change.server";
import { AdminPage } from "~/components/admin-page";
import { RegistrationChangeView } from "~/components/registration-change-view";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Change Registration"));
}

// An organizer's change of any registration of the meeting, until the meeting is complete.
export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireRegistrationsEdition(request, params.editionId);
  try {
    const options = await da.registrationChanges.options(actor, params.registrationId);
    if (options.registration.editionId !== edition.id) throw new NotFoundError();
    return {
      edition,
      blocked: null,
      options,
      history: await da.registrationChanges.history(actor, params.registrationId),
    };
  } catch (error) {
    if (error instanceof ValidationError || error instanceof DeadlinePassedError) {
      return { edition, blocked: error.message, options: null, history: [] };
    }
    refuse(error, request, "registrations");
  }
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireRegistrations(request, params.editionId);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  // The registration has to be this meeting's: the organizer's right is to this meeting's registrations.
  const { registration } = await da.registrationOwn
    .receipt(actor, params.registrationId)
    .catch((error) => refuse(error, request, "registrations"));
  if (registration.editionId !== params.editionId)
    return data({ error: "Not found." }, { status: 404 });
  const form = await readForm(request, FORM_LIMIT);
  return runChange(da, env, actor, params.registrationId, form);
}

export default function ChangeRegistration({ loaderData }: Route.ComponentProps) {
  const { edition, blocked, options, history } = loaderData;
  const actionData = useActionData<typeof action>();
  const base = `/admin/editions/${edition.id}/registrations`;
  return (
    <AdminPage
      title="Change Registration"
      edition={edition}
      parent={{ label: "Registrations", href: base }}
    >
      <RegistrationChangeView
        actionData={actionData}
        blocked={blocked}
        options={options}
        history={history}
        backTo={base}
        controlPasses={options?.controlPasses ?? false}
      />
    </AdminPage>
  );
}
