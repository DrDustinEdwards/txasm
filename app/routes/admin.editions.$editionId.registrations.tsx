import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Form, useActionData } from "react-router";
import { Table } from "capsomer/react/table";
import { EditionPageHead } from "~/components/edition-page-head";
import type { Route } from "./+types/admin.editions.$editionId.registrations";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { readForm } from "@dustinedwards/site-runtime/body";
import { requireChair, requireChairEdition } from "~/lib/auth.server";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  type PaymentMethod,
} from "~/lib/vocab";
import "capsomer/table.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Registrations"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  return { edition, rows: await da.registrations.listForEdition(actor, edition.id) };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireChair(request, params.editionId);
  const { registrations } = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const id = String(form.get("registrationId") ?? "");
  const intent = String(form.get("intent") ?? "");
  try {
    if (intent === "paid") {
      await registrations.markPaid(actor, id, {
        method: String(form.get("method") ?? "") as PaymentMethod,
        ref: String(form.get("ref") ?? ""),
      });
    } else if (intent === "unpaid" || intent === "refunded" || intent === "waived") {
      await registrations.setPayment(actor, id, intent);
    } else if (intent === "cancel" || intent === "restore") {
      await registrations.setStatus(actor, id, intent === "cancel" ? "cancelled" : "active");
    } else if (intent === "checkin" || intent === "checkout") {
      await registrations.checkIn(actor, id, intent === "checkin");
    } else {
      return { error: "Unknown action." };
    }
  } catch (error) {
    return formError(error);
  }
  return { ok: "Saved." };
}

function RowButton({ id, intent, label }: { id: string; intent: string; label: string }) {
  return (
    <Form method="post">
      <input type="hidden" name="registrationId" value={id} />
      <button
        type="submit"
        name="intent"
        value={intent}
        className="cap-btn"
        data-variant="link"
        data-size="sm"
      >
        {label}
      </button>
    </Form>
  );
}

export default function EditionRegistrations({ loaderData }: Route.ComponentProps) {
  const { edition, rows } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const active = rows.filter((row) => row.status === "active");
  const paid = active.filter((row) => row.paymentStatus === "paid");
  const sum = (list: typeof rows) => list.reduce((total, row) => total + row.totalCents, 0);

  return (
    <Stack gap={6}>
      <EditionPageHead
        title="Registrations"
        edition={edition}
        links={[
          { to: `/admin/editions/${edition.id}/categories`, label: "Fees" },
          {
            to: `/admin/editions/${edition.id}/registrations/export`,
            label: "Download spreadsheet",
          },
        ]}
      />
      <FormStatus status={status} />
      <Text>
        {active.length} registered, {paid.length} paid. {formatMoney(sum(paid), "usd")} received of{" "}
        {formatMoney(sum(active), "usd")} due. {active.filter((row) => row.checkedInAt).length}{" "}
        checked in.
      </Text>

      {rows.length === 0 ? (
        <p>Nobody has registered yet.</p>
      ) : (
        <Table caption="Registrations" captionHidden>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Type</th>
              <th scope="col">Total</th>
              <th scope="col">Payment</th>
              <th scope="col" className="cell-end">
                <span className="cap-sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className={row.status === "cancelled" ? "cap-muted" : undefined}>
                <td>
                  {row.lastName}, {row.firstName}
                  <br />
                  <Text as="span" size="small" tone="muted">
                    {[row.institution, row.email].filter(Boolean).join(" · ")}
                  </Text>
                </td>
                <td>
                  {row.categoryLabel}
                  {row.items.map((item) => (
                    <Text as="span" size="small" tone="muted" key={item.id}>
                      <br />
                      {item.quantity} × {item.label}
                    </Text>
                  ))}
                </td>
                <td>{formatMoney(row.totalCents, row.currency)}</td>
                <td>
                  {row.status === "cancelled"
                    ? "Cancelled"
                    : PAYMENT_STATUS_LABELS[row.paymentStatus]}
                  {row.paymentMethod ? `, ${PAYMENT_METHOD_LABELS[row.paymentMethod]}` : ""}
                  {row.paymentRef ? ` ${row.paymentRef}` : ""}
                  {row.checkedInAt ? ". Checked in" : ""}
                </td>
                <td className="cell-end">
                  {row.status === "cancelled" ? (
                    <RowButton id={row.id} intent="restore" label="Restore" />
                  ) : (
                    <Stack gap={2}>
                      {row.paymentStatus === "unpaid" ? (
                        <Form method="post" className="cap-cluster" data-justify="end">
                          <input type="hidden" name="registrationId" value={row.id} />
                          <select
                            name="method"
                            aria-label={`How ${row.firstName} ${row.lastName} paid`}
                            defaultValue="check"
                            className="cap-select"
                          >
                            {PAYMENT_METHODS.map((method) => (
                              <option key={method} value={method}>
                                {PAYMENT_METHOD_LABELS[method]}
                              </option>
                            ))}
                          </select>
                          <input
                            name="ref"
                            aria-label="Check or invoice number"
                            placeholder="Number"
                            className="cap-input"
                            size={8}
                          />
                          <button
                            type="submit"
                            name="intent"
                            value="paid"
                            className="cap-btn"
                            data-size="sm"
                          >
                            Mark paid
                          </button>
                        </Form>
                      ) : null}
                      <div className="cap-cluster" data-justify="end">
                        {row.paymentStatus === "unpaid" ? (
                          <RowButton id={row.id} intent="waived" label="No charge" />
                        ) : (
                          <RowButton id={row.id} intent="unpaid" label="Mark not paid" />
                        )}
                        {row.paymentStatus === "paid" ? (
                          <RowButton id={row.id} intent="refunded" label="Refunded" />
                        ) : null}
                        {row.checkedInAt ? (
                          <RowButton id={row.id} intent="checkout" label="Undo check-in" />
                        ) : (
                          <RowButton id={row.id} intent="checkin" label="Check in" />
                        )}
                        <RowButton id={row.id} intent="cancel" label="Cancel" />
                      </div>
                    </Stack>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Stack>
  );
}
