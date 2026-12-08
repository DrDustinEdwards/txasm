import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import { Panel } from "capsomer/react/panel";
import { Link } from "capsomer/react/link";
import { Table } from "capsomer/react/table";
import { EditionPageHead } from "~/components/edition-page-head";
import { FeeFields } from "~/components/fee-fields";
import type { Route } from "./+types/admin.editions.$editionId.categories";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { REGISTRATION_KIND_LABELS } from "~/lib/vocab";
import { DATE_TIME } from "~/lib/format";
import { formatDate } from "capsomer/behavior/time";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { parseFee } from "~/lib/registration-form.server";
import "capsomer/table.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Registration fees"));
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [edition, fees, editions] = await Promise.all([
    da.editions.getById(actor, params.editionId),
    da.registrationCategories.listForEdition(actor, params.editionId),
    da.editions.list(actor),
  ]);
  return {
    edition: { id: edition.id, name: edition.name },
    fees,
    others: editions
      .filter((e) => e.id !== params.editionId)
      .map((e) => ({ id: e.id, name: e.name })),
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireAdmin(request);
  const form = await readForm(request, FORM_LIMIT);
  const da = getDataAccess(context.get(cloudflareContext).env);
  try {
    if (form.get("intent") === "copy") {
      await da.registrationCategories.copyFrom(
        actor,
        params.editionId,
        String(form.get("fromEditionId") ?? ""),
      );
    } else {
      await da.registrationCategories.create(actor, params.editionId, parseFee(form));
    }
  } catch (error) {
    return formError(error);
  }
  return redirect(`/admin/editions/${params.editionId}/categories`);
}

export default function EditionFees({ loaderData }: Route.ComponentProps) {
  const { edition, fees, others } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const submitting = useNavigation().state === "submitting";

  return (
    <Stack gap={7}>
      <EditionPageHead
        title="Registration fees"
        edition={edition}
        links={[{ to: `/admin/editions/${edition.id}/registrations`, label: "Registrations" }]}
      />

      <FormStatus status={status} />

      {fees.length === 0 ? (
        <p>No fees yet. Add each registration type and add-on below, or copy another meeting's.</p>
      ) : (
        <Table caption="Registration fees" captionHidden>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Kind</th>
              <th scope="col">Price</th>
              <th scope="col">Early price</th>
              <th scope="col">Limit</th>
              <th scope="col">Offered</th>
              <th scope="col" className="cell-end">
                <span className="cap-sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {fees.map((fee) => (
              <tr key={fee.id}>
                <td>{fee.label}</td>
                <td>{REGISTRATION_KIND_LABELS[fee.kind]}</td>
                <td>{formatMoney(fee.amountCents, fee.currency)}</td>
                <td>
                  {fee.earlyAmountCents !== null && fee.earlyUntil
                    ? `${formatMoney(fee.earlyAmountCents, fee.currency)} until ${formatDate(fee.earlyUntil, DATE_TIME)}`
                    : ""}
                </td>
                <td>{fee.capacity ?? ""}</td>
                <td>{fee.active ? "Yes" : "No"}</td>
                <td className="cell-end">
                  <Link
                    to={`/admin/editions/${edition.id}/categories/${fee.id}`}
                    className="strong"
                  >
                    Edit
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      <Panel title="Add a fee">
        <Stack as={Form} method="post" noValidate>
          <FeeFields />
          <button type="submit" disabled={submitting} className="cap-btn" data-variant="primary">
            {submitting ? "Adding..." : "Add fee"}
          </button>
        </Stack>
      </Panel>

      {fees.length === 0 && others.length > 0 ? (
        <Panel title="Copy another meeting's fees">
          <Stack as={Form} method="post">
            <input type="hidden" name="intent" value="copy" />
            <Stack gap={2}>
              <label htmlFor="fromEditionId" className="cap-field-label">
                Meeting
              </label>
              <select id="fromEditionId" name="fromEditionId" className="cap-select">
                {others.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </Stack>
            <button type="submit" disabled={submitting} className="cap-btn">
              Copy fees
            </button>
          </Stack>
        </Panel>
      ) : null}
    </Stack>
  );
}
