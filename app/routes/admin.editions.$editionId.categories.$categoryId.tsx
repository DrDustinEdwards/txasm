import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import { Link } from "capsomer/react/link";
import { FeeFields } from "~/components/fee-fields";
import type { Route } from "./+types/admin.editions.$editionId.categories.$categoryId";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea, requireAreaEdition } from "~/lib/auth.server";
import { getDataAccess, isAdmin } from "~/lib/data-access";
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
  const fees = await da.registrationCategories.listForEdition(actor, params.editionId);
  const fee = fees.find((row) => row.id === params.categoryId);
  if (!fee) throw new Response("Not found", { status: 404 });
  return { edition, fee, allowReal: isAdmin(actor) && edition.isTest };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "registrations");
  const form = await readForm(request, FORM_LIMIT);
  try {
    const da = getDataAccess(context.get(cloudflareContext).env);
    await da.registrationCategories.update(actor, params.categoryId, parseFee(form));
  } catch (error) {
    return formError(error);
  }
  return redirect(`/admin/editions/${params.editionId}/categories`);
}

export default function EditFee({ loaderData }: Route.ComponentProps) {
  const { edition, fee, allowReal } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const submitting = useNavigation().state === "submitting";

  return (
    <AdminPage
      title={`Edit ${fee.label}`}
      edition={edition}
      parent={{ label: "Fees", href: `/admin/editions/${edition.id}/categories` }}
      narrow
    >
      <FormStatus status={status} />
      <Stack as={Form} method="post" noValidate>
        <FeeFields fee={fee} allowReal={allowReal} />
        <div className="cap-cluster">
          <button type="submit" disabled={submitting} className="cap-btn" data-variant="primary">
            {submitting ? "Saving..." : "Save changes"}
          </button>
          <Link to={`/admin/editions/${edition.id}/categories`}>Cancel</Link>
        </div>
      </Stack>
    </AdminPage>
  );
}
