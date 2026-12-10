import { Title } from "capsomer/react/text";
import { data, redirect, useActionData } from "react-router";
import { readForm } from "@dustinedwards/site-runtime/body";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import type { Route } from "./+types/my.registrations.$registrationId.change";
import { pageTitle } from "~/lib/site-meta";
import { requireActor } from "~/lib/auth.server";
import { DeadlinePassedError, getDataAccess, ValidationError } from "~/lib/data-access";
import { FORM_LIMIT } from "~/lib/form.server";
import { overLimit, RATES, TOO_MANY } from "~/lib/rate-limits.server";
import { runChange } from "~/lib/registration-change.server";
import { RegistrationChangeView } from "~/components/registration-change-view";
import "~/styles/member.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Change Registration"));
}

// The registrant's change of a registration they made, while registration is open.
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireActor(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  try {
    const options = await da.registrationChanges.options(actor, params.registrationId);
    // Only the account that made it changes it here; an organizer uses the meeting's registrations page.
    if (options.registration.registeredById !== actor.userId) {
      return redirect(
        `/admin/editions/${options.registration.editionId}/registrations/${params.registrationId}/change`,
      );
    }
    return {
      blocked: null,
      options,
      history: await da.registrationChanges.history(actor, params.registrationId),
    };
  } catch (error) {
    if (error instanceof ValidationError || error instanceof DeadlinePassedError) {
      return { blocked: error.message, options: null, history: [] };
    }
    throw error;
  }
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  if (await overLimit(env, `register:${actor.userId}`, RATES.register))
    return data({ error: TOO_MANY });
  const form = await readForm(request, FORM_LIMIT);
  return runChange(getDataAccess(env), env, actor, params.registrationId, form);
}

export default function ChangeMyRegistration({ loaderData }: Route.ComponentProps) {
  const { blocked, options, history } = loaderData;
  const actionData = useActionData<typeof action>();
  return (
    <div className="member-page">
      <div className="member-head">
        <Title as="h1" size={2}>
          Change Registration
        </Title>
      </div>
      <RegistrationChangeView
        actionData={actionData}
        blocked={blocked}
        options={options}
        history={history}
        backTo={"/my/registrations"}
      />
    </div>
  );
}
