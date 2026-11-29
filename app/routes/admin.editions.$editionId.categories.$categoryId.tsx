import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import { MoneyField, TextField } from "capsomer/react/field";
import { Link } from "capsomer/react/link";
import { SortOrderField } from "~/components/sort-order-field";
import type { Route } from "./+types/admin.editions.$editionId.categories.$categoryId";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { parseMoneyInput } from "@dustinedwards/site-runtime/money";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, parseSortOrder, FORM_LIMIT } from "~/lib/form.server";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Edit category"));
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireAdmin(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const categories = await da.registrationCategories.listForEdition(actor, params.editionId);
  const category = categories.find((row) => row.id === params.categoryId);
  if (!category) throw new Response("Not found", { status: 404 });
  return { editionId: params.editionId, category };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireAdmin(request);
  const form = await readForm(request, FORM_LIMIT);

  const label = String(form.get("label") ?? "").trim();
  const currency = String(form.get("currency") ?? "usd");
  const active = form.get("active") != null;
  const amountCents = parseMoneyInput(String(form.get("fee") ?? ""), currency);

  if (amountCents === null) {
    return { error: "Enter a fee of zero or more dollars." };
  }

  try {
    const { env } = context.get(cloudflareContext);
    await getDataAccess(env).registrationCategories.update(actor, params.categoryId, {
      label,
      amountCents,
      currency,
      sortOrder: parseSortOrder(form.get("sortOrder")),
      active,
    });
  } catch (error) {
    return formError(error);
  }

  return redirect(`/admin/editions/${params.editionId}/categories`);
}

export default function EditCategory({ loaderData }: Route.ComponentProps) {
  const { editionId, category } = loaderData;
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const status = useActionStatus(actionData);

  return (
    <div className="form-page cap-stack" data-gap="6">
      <Stack gap={2}>
        <h1 className="page-title">Edit category</h1>
        <p>Type: {category.key}</p>
      </Stack>

      <FormStatus status={status} />

      <Stack as={Form} method="post" noValidate>
        <TextField
          id="label"
          label="Label"
          name="label"
          type="text"
          required
          defaultValue={category.label}
        />
        <MoneyField
          id="fee"
          name="fee"
          label="Fee (dollars)"
          required
          defaultCents={category.amountCents}
        />
        <TextField
          id="currency"
          label="Currency"
          name="currency"
          type="text"
          defaultValue={category.currency.toUpperCase()}
        />
        <SortOrderField id="sortOrder" defaultValue={category.sortOrder} />
        <div className="cap-cluster">
          <input id="active" name="active" type="checkbox" defaultChecked={category.active} />
          <label htmlFor="active" className="small strong">
            Active
          </label>
        </div>

        <div className="cap-cluster">
          <button type="submit" disabled={submitting} className="cap-btn" data-variant="primary">
            {submitting ? "Saving..." : "Save changes"}
          </button>
          <Link to={`/admin/editions/${editionId}/categories`} className="small strong cap-muted">
            Cancel
          </Link>
        </div>
      </Stack>
    </div>
  );
}
