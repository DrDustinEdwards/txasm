import { boughtLine } from "~/lib/registration-lines";
import { notifyRegistration } from "~/lib/notify.server";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { useActionData } from "react-router";
import { Disclosure } from "capsomer/react/disclosure";
import { Empty } from "capsomer/react/empty";
import { ButtonLink } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import { TextField } from "capsomer/react/field";
import { NativeSelect } from "capsomer/react/select-native";
import { AdminAction } from "~/components/admin-action";
import { ConfirmForm, RowAction } from "~/components/confirm-form";
import { IntentForm } from "~/components/intent-form";
import { findList, PageFind } from "~/components/page-find";
import { AdminPage } from "~/components/admin-page";
import type { Route } from "./+types/admin.editions.$editionId.registrations";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { plural } from "@drdustinedwards/site-helpers/text";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { formatDate } from "capsomer/behavior/time";
import { DATE_TIME, formatDeadline, joinMeta } from "~/lib/format";
import { readForm } from "@dustinedwards/site-runtime/body";
import { requireRegistrations, requireRegistrationsEdition } from "~/lib/auth.server";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import {
  DEFAULT_CURRENCY,
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  type PaymentMethod,
} from "~/lib/vocab";
import "capsomer/disclosure.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Registrations"));
}

const SHOWS = ["all", "unpaid", "arriving", "canceled"] as const;
const SHOW_LABELS: Record<(typeof SHOWS)[number], string> = {
  all: "Everyone",
  unpaid: "Not paid",
  arriving: "Not checked in",
  canceled: "Canceled",
};
const PAYMENT_TONES = { unpaid: "warn", paid: "ok", refunded: "info", waived: "ok" } as const;

// The filter, search, counts and totals are worked out here, so the page gets only the rows it shows.
export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireRegistrationsEdition(request, params.editionId);
  const all = await da.registrations.listForEdition(actor, edition.id);
  const active = all.filter((row) => row.status === "active");
  const sum = (list: typeof all) => list.reduce((total, row) => total + row.totalCents, 0);
  const owing = active.filter((row) => row.paymentStatus === "unpaid");
  const { rows, ...list } = findList(all, new URL(request.url), {
    shows: SHOWS,
    keep: {
      all: () => true,
      unpaid: (row) => row.status === "active" && row.paymentStatus === "unpaid",
      arriving: (row) => row.status === "active" && !row.checkedInAt,
      canceled: (row) => row.status === "canceled",
    },
    text: (row) => `${row.firstName} ${row.lastName} ${row.email} ${row.institution ?? ""}`,
    perPage: Math.max(all.length, 1),
  });
  return {
    edition,
    rows,
    ...list,
    registered: all.length,
    summary: {
      currency: all[0]?.currency ?? DEFAULT_CURRENCY,
      active: active.length,
      received: sum(active.filter((row) => row.paymentStatus === "paid")),
      billed: sum(active),
      owing: owing.length,
      owed: sum(owing),
      arrived: active.filter((row) => row.checkedInAt).length,
      refundsDue: all.filter((row) => row.refundDue || row.paidTwice).length,
    },
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireRegistrations(request, params.editionId);
  const { env } = context.get(cloudflareContext);
  const { registrations } = getDataAccess(env);
  const form = await readForm(request, FORM_LIMIT);
  const id = String(form.get("registrationId") ?? "");
  const intent = String(form.get("intent") ?? "");
  try {
    if (intent === "paid") {
      await registrations.markPaid(actor, id, {
        method: String(form.get("method") ?? "") as PaymentMethod,
        ref: String(form.get("ref") ?? ""),
      });
      await notifyRegistration(env, id, "paid");
    } else if (intent === "unpaid" || intent === "refunded" || intent === "waived") {
      await registrations.setPayment(actor, id, intent);
    } else if (intent === "cancel" || intent === "restore") {
      await registrations.setStatus(actor, id, intent === "cancel" ? "canceled" : "active");
      if (intent === "cancel") await notifyRegistration(env, id, "canceled");
    } else if (intent === "checkin" || intent === "checkout") {
      await registrations.checkIn(actor, params.editionId, id, intent === "checkin");
    } else {
      return { error: "Unknown action." };
    }
  } catch (error) {
    return formError(error);
  }
  return { ok: "Saved." };
}

export default function EditionRegistrations({ loaderData }: Route.ComponentProps) {
  const { edition, rows, q, show, counts, registered, summary } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const money = (cents: number) => formatMoney(cents, summary.currency);
  const base = `/admin/editions/${edition.id}/registrations`;

  return (
    <AdminPage
      title="Registrations"
      edition={edition}
      actions={
        <ButtonLink
          to={`/admin/editions/${edition.id}/registrations/export`}
          size="sm"
          reloadDocument
        >
          Download spreadsheet
        </ButtonLink>
      }
    >
      <FormStatus status={status} />

      {registered === 0 ? (
        <Empty
          kind="nothing-yet"
          title="Nobody has registered yet."
          action={
            <AdminAction to={`/admin/editions/${edition.id}/categories`} button>
              Set the fees
            </AdminAction>
          }
        />
      ) : (
        <>
          <Text size="small" tone="muted">
            {summary.active} registered. Received {money(summary.received)} of{" "}
            {money(summary.billed)}
            {summary.owing > 0 ? `; ${summary.owing} not paid (${money(summary.owed)})` : ""}
            {summary.refundsDue > 0 ? `; ${plural(summary.refundsDue, "refund")} due` : ""}. Checked
            in {summary.arrived} of {summary.active}.
          </Text>
          <div className="cap-cluster">
            <ButtonLink to={`${base}/check-in`}>Open the check-in desk</ButtonLink>
            <ButtonLink to={`${base}/badges`} reloadDocument>
              Download name badges
            </ButtonLink>
          </div>

          <PageFind
            base={base}
            q={q}
            show={show}
            labelFor="Find a name, email or institution"
            placeholder="Find a name, email or institution"
            shows={SHOWS.map((key) => ({ key, label: SHOW_LABELS[key], count: counts[key] }))}
          />

          {rows.length === 0 ? (
            <Empty kind="no-match" title="No registration matches." />
          ) : (
            <ul className="divided" aria-label="Registrations">
              {rows.map((row) => {
                const name = `${row.firstName} ${row.lastName}`;
                const canceled = row.status === "canceled";
                const fields = { registrationId: row.id };
                const sr = <span className="cap-sr-only"> {name}</span>;
                return (
                  <li key={row.id} className="row-pad">
                    <Stack gap={2}>
                      <div className="cap-spread">
                        <Stack gap={1}>
                          <strong>
                            {row.lastName}, {row.firstName}
                          </strong>
                          <Text as="span" size="small" tone="muted">
                            {joinMeta([row.institution, row.email])}
                          </Text>
                          <Text as="span" size="small">
                            {boughtLine(row)}
                          </Text>
                          {row.refundPolicyAgreedAt && row.noRefundAfter ? (
                            <Text as="span" size="small" tone="muted">
                              Agreed {formatDate(row.refundPolicyAgreedAt, DATE_TIME)} to no refund
                              after {formatDeadline(row.noRefundAfter)}
                              {row.canceledAt
                                ? `; canceled ${formatDate(row.canceledAt, DATE_TIME)}`
                                : ""}
                            </Text>
                          ) : null}
                        </Stack>
                        <span className="cap-cluster" data-justify="end">
                          <strong className="tabular">
                            {formatMoney(row.totalCents, row.currency)}
                          </strong>
                          {canceled ? (
                            <Pill tone={row.refundDue ? "crit" : "muted"}>
                              {row.refundDue
                                ? "Paid, registration canceled: refund due"
                                : row.feeKept
                                  ? "Canceled after the refund deadline: fee kept"
                                  : "Canceled"}
                            </Pill>
                          ) : (
                            <Pill tone={PAYMENT_TONES[row.paymentStatus]}>
                              {PAYMENT_STATUS_LABELS[row.paymentStatus]}
                              {row.paymentMethod
                                ? `, ${PAYMENT_METHOD_LABELS[row.paymentMethod].toLowerCase()}`
                                : ""}
                              {row.paymentRef ? ` ${row.paymentRef}` : ""}
                            </Pill>
                          )}
                          {row.paidTwice ? <Pill tone="crit">Paid twice: refund due</Pill> : null}
                          {row.paymentReceived ? (
                            <Pill tone="crit">
                              {row.paymentReceived.owedCents !== null
                                ? `Payment taken, amount differs: ${formatMoney(row.paymentReceived.amountCents, row.currency)} taken, ${formatMoney(row.paymentReceived.owedCents, row.currency)} owed. Check PayPal`
                                : `Payment received, check this registration: ${formatMoney(row.paymentReceived.amountCents, row.currency)}`}
                            </Pill>
                          ) : null}
                          {row.checkedInAt && !canceled ? <Pill tone="ok">Checked in</Pill> : null}
                        </span>
                      </div>
                      {canceled ? (
                        <RowAction intent="restore" fields={fields}>
                          Restore{sr}
                        </RowAction>
                      ) : (
                        <div className="cap-cluster">
                          {row.checkedInAt ? null : (
                            <RowAction intent="checkin" fields={fields} variant="default">
                              Check in{sr}
                            </RowAction>
                          )}
                          <Disclosure
                            summary={row.paymentStatus === "unpaid" ? "Record payment" : "Change"}
                            size="sm"
                            marker="triangle"
                          >
                            <Stack gap={3}>
                              {row.paymentStatus === "unpaid" ? (
                                <IntentForm
                                  intent="paid"
                                  fields={fields}
                                  submit="Mark paid"
                                  size="sm"
                                  inline
                                >
                                  <NativeSelect
                                    name="method"
                                    aria-label={`How ${name} paid`}
                                    size="sm"
                                    defaultValue="check"
                                    options={PAYMENT_METHODS.map((method) => ({
                                      value: method,
                                      label: PAYMENT_METHOD_LABELS[method],
                                    }))}
                                  />
                                  <TextField
                                    name="ref"
                                    label="Check or invoice number"
                                    labelHidden
                                    placeholder="Check or invoice number"
                                  />
                                </IntentForm>
                              ) : null}
                              <div className="cap-cluster">
                                {row.paymentStatus === "unpaid" ? (
                                  <RowAction intent="waived" fields={fields}>
                                    No charge{sr}
                                  </RowAction>
                                ) : (
                                  <ConfirmForm
                                    intent="unpaid"
                                    fields={fields}
                                    confirm={{
                                      title: `Mark ${name} not paid?`,
                                      lead: "The payment method and reference are cleared.",
                                      action: "Mark not paid",
                                    }}
                                  >
                                    Mark not paid{sr}
                                  </ConfirmForm>
                                )}
                                {row.paymentStatus === "paid" ? (
                                  <ConfirmForm
                                    intent="refunded"
                                    fields={fields}
                                    confirm={{
                                      title: `Mark ${name} refunded?`,
                                      action: "Mark refunded",
                                    }}
                                  >
                                    Mark refunded{sr}
                                  </ConfirmForm>
                                ) : null}
                                {row.checkedInAt ? (
                                  <RowAction intent="checkout" fields={fields}>
                                    Undo check-in{sr}
                                  </RowAction>
                                ) : null}
                                <ConfirmForm
                                  intent="cancel"
                                  fields={fields}
                                  variant="danger"
                                  confirm={{
                                    title: `Cancel the registration for ${name}?`,
                                    action: "Cancel registration",
                                    cancelLabel: "Keep registration",
                                  }}
                                >
                                  Cancel registration{sr}
                                </ConfirmForm>
                              </div>
                            </Stack>
                          </Disclosure>
                        </div>
                      )}
                    </Stack>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </AdminPage>
  );
}
