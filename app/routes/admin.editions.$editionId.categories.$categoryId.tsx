import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { redirect, useActionData } from "react-router";
import { AdminForm } from "~/components/admin-form";
import { fieldErrorsOf } from "~/lib/field-errors";
import { requireFields } from "~/lib/admin-form.server";
import { FeeFields } from "~/components/fee-fields";
import type { Route } from "./+types/admin.editions.$editionId.categories.$categoryId";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea, requireAreaEdition } from "~/lib/auth.server";
import { getDataAccess, isAdmin, NotFoundError } from "~/lib/data-access";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { parseFee } from "~/lib/registration-form.server";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Edit Fee"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireAreaEdition(
    request,
    "registrations",
    params.editionId,
  );
  // The Real Payment setting is the admins' alone and only in a test meeting (docs/test-meeting.md).
  const allowReal = isAdmin(actor) && edition.isTest;
  if (params.categoryId === "new") return { edition, fee: null, allowReal };
  const fees = await da.registrationCategories.listForEdition(actor, params.editionId);
  const fee = fees.find((row) => row.id === params.categoryId);
  if (!fee) throw new Response("Not found", { status: 404 });
  return { edition, fee, allowReal };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "registrations", params.editionId);
  const form = await readForm(request, FORM_LIMIT);
  try {
    requireFields(form, { label: "the fee's name", fee: "a price" });
    const da = getDataAccess(context.get(cloudflareContext).env);
    if (params.categoryId === "new") {
      await da.registrationCategories.create(actor, params.editionId, parseFee(form));
    } else {
      // The fee must be one of this meeting's: an id from another meeting is not found here.
      const fees = await da.registrationCategories.listForEdition(actor, params.editionId);
      if (!fees.some((row) => row.id === params.categoryId)) throw new NotFoundError("Not found");
      await da.registrationCategories.update(actor, params.categoryId, parseFee(form));
    }
  } catch (error) {
    return formError(error);
  }
  return redirect(`/admin/editions/${params.editionId}/categories`);
}

export default function EditFee({ loaderData }: Route.ComponentProps) {
  const { edition, fee, allowReal } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const errors = fieldErrorsOf(actionData);
  const back = `/admin/editions/${edition.id}/categories`;

  return (
    <AdminPage
      title={fee ? fee.label : "Add Fee"}
      edition={edition}
      parent={{ label: "Fees", href: back }}
      current={fee ? fee.label : "Add Fee"}
    >
      <FormStatus status={status} />
      <AdminForm
        intent={fee ? "update" : "create"}
        submit={fee ? "Save Changes" : "Add Fee"}
        busy={fee ? "Saving..." : "Adding..."}
        cancelTo={back}
        errors={errors}
        post={actionData}
        sticky
      >
        <FeeFields fee={fee ?? undefined} errors={errors} allowReal={allowReal} />
      </AdminForm>
    </AdminPage>
  );
}
