import { useActionData } from "react-router";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Panel } from "capsomer/react/panel";
import { ButtonLink } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import { StatTile, StatTiles } from "capsomer/react/stat-tile";
import { Field, TextField } from "capsomer/react/field";
import { NativeSelect } from "capsomer/react/select-native";
import { formatDate } from "capsomer/behavior/time";
import "capsomer/stat-tile.css";
import "~/styles/admin-home.css";
import "~/styles/admin-lists.css";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { formatMoney, moneyInputValue } from "@dustinedwards/site-runtime/money";
import type { Route } from "./+types/admin.editions.$editionId.registrations.$registrationId";
import { AdminPage } from "~/components/admin-page";
import { ConfirmForm, RowAction } from "~/components/confirm-form";
import { IntentForm } from "~/components/intent-form";
import { FactList } from "~/components/fact-list";
import { PageMenu } from "~/components/page-menu";
import { DangerSection, FormSection } from "~/components/form-layout";
import { requireRegistrationsEdition } from "~/lib/auth.server";
import type { getDataAccess } from "~/lib/data-access";
import { DATE_MEDIUM, DATE_TIME, formatDeadline } from "~/lib/format";
import { changeLine, lineItems } from "~/lib/registration-lines";
import { registrationStatus } from "~/lib/registration-status";
import { registrationAction } from "~/lib/registration-actions.server";
import { pageTitle } from "~/lib/site-meta";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS } from "~/lib/vocab";

export function meta({ matches, loaderData }: Route.MetaArgs) {
  const row = loaderData?.row;
  return privateMeta(pageTitle(matches, row ? `${row.firstName} ${row.lastName}` : "Registration"));
}

type Row = Awaited<
  ReturnType<ReturnType<typeof getDataAccess>["registrations"]["listForEdition"]>
>[number];

// One registration of the meeting: who it is, what they bought, the money, the check-in and every action on it.
export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireRegistrationsEdition(request, params.editionId);
  const row = (await da.registrations.listForEdition(actor, edition.id)).find(
    (candidate) => candidate.id === params.registrationId,
  );
  if (!row) throw new Response("Not found", { status: 404 });
  const [history, held] = await Promise.all([
    da.registrationChanges.history(actor, row.id),
    da.registrations.heldPayments(actor, row.id),
  ]);
  return { edition, row, history, ...moneyText(row, history), ...refundStart(row, held) };
}

// Every amount the page shows arrives as text, and the refund box's starting amount with it: formatting here keeps the
// shared money module out of this route's browser chunk, so it stays in the one chunk the public registration pages load.
function moneyText(
  row: Row,
  history: Array<{
    amountCents: number;
    fromTotalCents: number | null;
    toTotalCents: number | null;
  }>,
): { amounts: Record<number, string> } {
  const cents = [
    row.totalCents,
    row.paidCents,
    row.balanceCents,
    row.refundOwedCents,
    row.refundNotAssignedCents,
    row.paymentReceived?.amountCents ?? 0,
    row.paymentReceived?.owedCents ?? 0,
    0,
    ...lineItems(row).map((line) => line.cents),
    ...history.flatMap((change) => [
      Math.abs(change.amountCents),
      change.fromTotalCents ?? 0,
      change.toTotalCents ?? 0,
    ]),
  ];
  return {
    amounts: Object.fromEntries(cents.map((c) => [c, formatMoney(c, row.currency)])),
  };
}

// What the refund form starts with. The payment is asked only when more than one still holds money: the one the provider
// already reports a refund of comes first, and the amount is never more than it holds.
function refundStart(
  row: Row,
  held: Awaited<ReturnType<ReturnType<typeof getDataAccess>["registrations"]["heldPayments"]>>,
) {
  const first = held.find((payment) => payment.reportedCents > 0) ?? held[0];
  const cents = Math.min(row.refundOwedCents, first?.heldCents ?? 0);
  return {
    refundInput: cents > 0 ? moneyInputValue(cents, row.currency) : "",
    refundOf: first?.paymentId ?? "",
    heldPayments: held.map((payment) => ({
      value: payment.paymentId ?? "",
      label: `${payment.method ? PAYMENT_METHOD_LABELS[payment.method] : "Recorded by Hand"}${
        payment.paidAt ? `, ${formatDate(payment.paidAt, DATE_MEDIUM)}` : ""
      } (${formatMoney(payment.heldCents, row.currency)})`,
    })),
  };
}

export async function action(args: Route.ActionArgs) {
  return registrationAction(args);
}

export default function RegistrationDetail({ loaderData }: Route.ComponentProps) {
  const { edition, row, history, amounts, refundInput, refundOf, heldPayments } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const base = `/admin/editions/${edition.id}/registrations`;
  const name = `${row.firstName} ${row.lastName}`;
  const money = (cents: number) => amounts[cents];
  const canceled = row.status === "canceled";
  const state = registrationStatus(row);
  const fields = { registrationId: row.id };
  const owesMoney = !canceled && row.balanceCents > 0;
  const owedBack = row.refundOwedCents > 0 || row.refundNotAssignedCents > 0;

  return (
    <AdminPage
      title={name}
      edition={edition}
      parent={{ label: "Registrations", href: base }}
      badges={
        <>
          <Pill tone={state.tone}>{state.label}</Pill>
          {row.checkedInAt && !canceled ? <Pill tone="ok">Checked In</Pill> : null}
        </>
      }
      actions={
        <>
          {canceled ? null : (
            <ButtonLink to={`${base}/${row.id}/change`} variant="primary">
              Change Registration
            </ButtonLink>
          )}
          <PageMenu
            items={[
              ...(canceled
                ? []
                : [{ label: "Hand Over to Another Person", href: `${base}/${row.id}/change` }]),
              {
                label: "Download Receipt",
                href: `/registrations/${row.id}/receipt`,
              },
            ]}
          />
        </>
      }
    >
      <FormStatus status={status} />
      {row.paymentReceived ? (
        <div className="cap-cluster">
          <Pill tone="crit">
            {row.paymentReceived.owedCents !== null
              ? `Payment taken, amount differs: ${money(row.paymentReceived.amountCents)} taken, ${money(row.paymentReceived.owedCents)} owed`
              : `Payment received, check this registration: ${money(row.paymentReceived.amountCents)}`}
          </Pill>
        </div>
      ) : null}

      <StatTiles label="Money" layout="balanced">
        <StatTile figure={money(row.totalCents)} label="Total" />
        <StatTile figure={money(row.paidCents)} label="Received" />
        {row.refundOwedCents > 0 ? (
          <StatTile figure={money(row.refundOwedCents)} label="Refund Due" tone="warn" />
        ) : (
          <StatTile
            figure={money(canceled ? 0 : row.balanceCents)}
            label="Balance Due"
            tone={owesMoney ? "warn" : undefined}
          />
        )}
      </StatTiles>

      <div className="detail-grid">
        <Stack gap={6}>
          <Panel title="Attendee">
            <FactList
              facts={[
                { label: "Name", value: name },
                { label: "Email", value: row.email },
                ...(row.institution ? [{ label: "Institution", value: row.institution }] : []),
                { label: "Badge Name", value: row.badgeName ?? name },
                { label: "Registration", value: row.categoryLabel },
                { label: "Registered", value: formatDate(row.createdAt, DATE_MEDIUM) },
                ...(row.dietary ? [{ label: "Dietary", value: row.dietary }] : []),
                ...(row.accessNeeds ? [{ label: "Access Needs", value: row.accessNeeds }] : []),
                ...(row.emergencyContact
                  ? [{ label: "Emergency Contact", value: row.emergencyContact }]
                  : []),
                { label: "Photos", value: row.photoOk ? "Permitted" : "Not permitted" },
              ]}
            />
          </Panel>

          <Panel title="What They Bought">
            <ul className="bought">
              {lineItems(row).map((line, index) => (
                <li key={`${index}-${line.label}`}>
                  <span>{line.label}</span>
                  <span className="money">{money(line.cents)}</span>
                </li>
              ))}
              <li className="total">
                <span>Total</span>
                <span className="money">{money(row.totalCents)}</span>
              </li>
            </ul>
            {row.noRefundAfter ? (
              <Text size="small" tone="muted">
                No refund after {formatDeadline(row.noRefundAfter)}
                {row.canceledAt ? `; canceled ${formatDate(row.canceledAt, DATE_TIME)}` : ""}.
              </Text>
            ) : null}
          </Panel>

          <Panel title="History">
            {history.length === 0 ? (
              <Text tone="muted">Nothing has changed since this person registered.</Text>
            ) : (
              <ul className="history">
                {history.map((change) => (
                  <li key={change.id}>
                    <span className="when">{formatDate(change.createdAt, DATE_MEDIUM)}</span>
                    <span>{changeLine(change, money)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </Stack>

        <Stack gap={6}>
          <Panel title="Payment" id="payment">
            <Stack gap={4}>
              <FactList
                facts={[
                  { label: "Status", value: PAYMENT_STATUS_LABELS[row.paymentStatus] },
                  ...(row.paymentMethod
                    ? [{ label: "Method", value: PAYMENT_METHOD_LABELS[row.paymentMethod] }]
                    : []),
                  ...(row.paymentRef ? [{ label: "Reference", value: row.paymentRef }] : []),
                  ...(row.paidAt
                    ? [{ label: "Paid On", value: formatDate(row.paidAt, DATE_MEDIUM) }]
                    : []),
                ]}
              />
              {owesMoney ? (
                <IntentForm
                  intent="paid"
                  fields={{ ...fields, revision: row.revision }}
                  submit="Record Payment"
                  size="sm"
                  inline
                >
                  <NativeSelect
                    name="method"
                    aria-label={`How ${name} Paid`}
                    size="sm"
                    defaultValue="check"
                    options={PAYMENT_METHODS.map((method) => ({
                      value: method,
                      label: PAYMENT_METHOD_LABELS[method],
                    }))}
                  />
                  <TextField name="ref" label="Check or Invoice Number" />
                </IntentForm>
              ) : null}
              {canceled ? null : (
                <div className="cap-cluster">
                  {row.paymentStatus === "unpaid" ? (
                    <RowAction intent="waived" fields={fields}>
                      No Charge
                    </RowAction>
                  ) : (
                    <ConfirmForm
                      intent="unpaid"
                      fields={fields}
                      confirm={{
                        title: `Mark ${name} not paid?`,
                        body: [
                          `The payment method and reference are cleared and ${money(row.totalCents)} shows as owed again. No money is moved.`,
                        ],
                        action: "Mark Not Paid",
                      }}
                    >
                      Mark Not Paid
                    </ConfirmForm>
                  )}
                  {row.paymentStatus === "paid" ? (
                    <ConfirmForm
                      intent="refunded"
                      fields={fields}
                      confirm={{
                        title: `Mark ${name} refunded?`,
                        body: [
                          `The registration shows as refunded. This records a refund; it does not send ${money(row.paidCents)} back. Use the payment provider for that.`,
                          "The person who registered is emailed.",
                        ],
                        action: "Mark Refunded",
                      }}
                    >
                      Mark Refunded
                    </ConfirmForm>
                  ) : null}
                </div>
              )}
            </Stack>
          </Panel>

          {owedBack ? (
            <Panel title="Refund" id="refund">
              <Stack gap={3}>
                {row.refundOwedCents > 0 ? (
                  <Text>{money(row.refundOwedCents)} is owed back.</Text>
                ) : null}
                {row.refundNotAssignedCents > 0 ? (
                  <Text>
                    {money(row.refundNotAssignedCents)} was already refunded by the payment provider
                    and is not recorded for a registration yet.
                  </Text>
                ) : null}
                <Text>Recording a refund emails the person who registered.</Text>
                <IntentForm
                  key={row.refundOwedCents}
                  intent="refundReturned"
                  fields={{ ...fields, revision: row.revision }}
                  submit="Record Refund"
                  size="sm"
                  inline
                >
                  {heldPayments.length > 1 ? (
                    <Field label="Payment">
                      <NativeSelect
                        name="payment"
                        size="sm"
                        defaultValue={refundOf}
                        options={heldPayments}
                      />
                    </Field>
                  ) : null}
                  <TextField
                    name="amount"
                    label="Amount Refunded"
                    defaultValue={refundInput}
                    inputMode="decimal"
                  />
                </IntentForm>
              </Stack>
            </Panel>
          ) : null}

          <Panel title="Check-In">
            <Stack gap={3}>
              <Text>
                {canceled
                  ? "Canceled, so not expected."
                  : row.checkedInAt
                    ? `Checked in ${formatDate(row.checkedInAt, DATE_TIME)}.`
                    : "Not checked in."}
              </Text>
              {canceled ? null : row.checkedInAt ? (
                <div className="cap-cluster">
                  <RowAction intent="checkout" fields={fields}>
                    Undo Check-In
                  </RowAction>
                </div>
              ) : (
                <div className="cap-cluster">
                  <RowAction intent="checkin" fields={fields} variant="default">
                    Check In
                  </RowAction>
                </div>
              )}
            </Stack>
          </Panel>
        </Stack>
      </div>

      {canceled ? (
        <FormSection title="Restore This Registration">
          <Text size="small" tone="muted">
            Restoring makes this registration active again.
          </Text>
          <div>
            <RowAction intent="restore" fields={fields} variant="default">
              Restore Registration
            </RowAction>
          </div>
        </FormSection>
      ) : (
        <DangerSection title="Cancel This Registration">
          <Text size="small" tone="muted">
            A canceled registration keeps its record and any money taken, and is not expected at the
            meeting.
          </Text>
          <div>
            <ConfirmForm
              intent="cancel"
              fields={fields}
              variant="default"
              confirm={{
                title: `Cancel the registration for ${name}?`,
                body: [
                  `${name} is no longer expected at ${edition.name} and is emailed that the registration is canceled.`,
                  row.paidCents > 0
                    ? `${money(row.paidCents)} has been received. It is not sent back automatically: a refund is recorded separately.`
                    : "Nothing has been paid.",
                ],
                action: "Cancel Registration",
                cancelLabel: "Keep Registration",
              }}
            >
              Cancel Registration
            </ConfirmForm>
          </div>
        </DangerSection>
      )}
    </AdminPage>
  );
}
