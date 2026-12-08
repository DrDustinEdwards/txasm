import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Form, useActionData } from "react-router";
import { Disclosure } from "capsomer/react/disclosure";
import { Empty } from "capsomer/react/empty";
import { Link } from "capsomer/react/link";
import { StaticStatTile, StatTiles } from "capsomer/react/stat-tile";
import { Pill } from "capsomer/react/status";
import { AdminAction } from "~/components/admin-action";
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
import "capsomer/disclosure.css";
import "capsomer/stat-tile.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Registrations"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
  const show = SHOWS.find((known) => known === url.searchParams.get("show")) ?? "all";
  return { edition, rows: await da.registrations.listForEdition(actor, edition.id), q, show };
}

const SHOWS = ["all", "unpaid", "arriving", "canceled"] as const;
const SHOW_LABELS: Record<(typeof SHOWS)[number], string> = {
  all: "Everyone",
  unpaid: "Not paid",
  arriving: "Not checked in",
  canceled: "Canceled",
};
const PAYMENT_TONES = { unpaid: "warn", paid: "ok", refunded: "info", waived: "ok" } as const;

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
      await registrations.setStatus(actor, id, intent === "cancel" ? "canceled" : "active");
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

function RowButton({
  id,
  intent,
  label,
  primary = false,
  subject,
}: {
  id: string;
  intent: string;
  label: string;
  primary?: boolean;
  subject?: string;
}) {
  return (
    <Form method="post">
      <input type="hidden" name="registrationId" value={id} />
      <button
        type="submit"
        name="intent"
        value={intent}
        className="cap-btn"
        data-variant={primary ? undefined : "link"}
        data-size="sm"
      >
        {label}
        {subject ? <span className="cap-sr-only"> {subject}</span> : null}
      </button>
    </Form>
  );
}

export default function EditionRegistrations({ loaderData }: Route.ComponentProps) {
  const { edition, rows, q, show } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const active = rows.filter((row) => row.status === "active");
  const paid = active.filter((row) => row.paymentStatus === "paid");
  const owing = active.filter((row) => row.paymentStatus === "unpaid");
  const arrived = active.filter((row) => row.checkedInAt);
  const sum = (list: typeof rows) => list.reduce((total, row) => total + row.totalCents, 0);
  const base = `/admin/editions/${edition.id}/registrations`;
  const needle = q.toLowerCase();
  const shown = rows.filter((row) => {
    if (show === "canceled" ? row.status !== "canceled" : row.status === "canceled") return false;
    if (show === "unpaid" && row.paymentStatus !== "unpaid") return false;
    if (show === "arriving" && row.checkedInAt) return false;
    return (
      !needle ||
      [row.firstName, row.lastName, row.email, row.institution ?? ""].some((text) =>
        text.toLowerCase().includes(needle),
      )
    );
  });

  return (
    <Stack gap={6}>
      <EditionPageHead
        title="Registrations"
        edition={edition}
        links={[
          { to: `/admin/editions/${edition.id}/categories`, label: "Fees", adminOnly: true },
          { to: `${base}/export`, label: "Download spreadsheet" },
        ]}
      />
      <FormStatus status={status} />

      {rows.length === 0 ? (
        <Empty
          kind="nothing-yet"
          title="Nobody has registered yet."
          action={
            <AdminAction
              to={`/admin/editions/${edition.id}/categories`}
              button
              ownerNote="Ask the site owner to set the fees."
            >
              Set the fees
            </AdminAction>
          }
        />
      ) : (
        <>
          <div className="tiles-compact">
            <StatTiles label="Registration so far" layout="grid">
              <StaticStatTile label="Registered" figure={active.length} />
              <StaticStatTile
                label="Received"
                figure={formatMoney(sum(paid), "usd")}
                detail={`of ${formatMoney(sum(active), "usd")}`}
              />
              <StaticStatTile
                label="Not paid"
                figure={owing.length}
                tone={owing.length > 0 ? "warn" : "ok"}
                detail={owing.length > 0 ? formatMoney(sum(owing), "usd") : undefined}
              />
              <StaticStatTile
                label="Checked in"
                figure={arrived.length}
                detail={`of ${active.length}`}
              />
            </StatTiles>
          </div>

          <Stack gap={3}>
            <Form method="get" className="cap-cluster" role="search">
              <label htmlFor="q" className="cap-sr-only">
                Find a name, email or institution
              </label>
              <input
                id="q"
                name="q"
                type="search"
                defaultValue={q}
                placeholder="Find a name, email or institution"
                className="cap-input find"
              />
              {show === "all" ? null : <input type="hidden" name="show" value={show} />}
              <button type="submit" className="cap-btn" data-size="sm">
                Find
              </button>
            </Form>
            <nav aria-label="Show" className="cap-cluster filter-links">
              {SHOWS.map((key) => (
                <Link
                  key={key}
                  to={`${base}?${new URLSearchParams({ ...(q ? { q } : {}), ...(key === "all" ? {} : { show: key }) })}`}
                  aria-current={key === show ? "page" : undefined}
                >
                  {SHOW_LABELS[key]}
                </Link>
              ))}
            </nav>
          </Stack>

          {shown.length === 0 ? (
            <Empty kind="no-match" title="No registration matches." />
          ) : (
            <ul className="divided" aria-label="Registrations">
              {shown.map((row) => {
                const name = `${row.firstName} ${row.lastName}`;
                const canceled = row.status === "canceled";
                return (
                  <li key={row.id} className="row-pad">
                    <Stack gap={2}>
                      <div className="cap-spread">
                        <Stack gap={1}>
                          <strong>
                            {row.lastName}, {row.firstName}
                          </strong>
                          <Text as="span" size="small" tone="muted">
                            {[row.institution, row.email].filter(Boolean).join(" \u00b7 ")}
                          </Text>
                          <Text as="span" size="small">
                            {[
                              row.categoryLabel,
                              ...row.items.map((item) => `${item.quantity} \u00d7 ${item.label}`),
                            ].join(", ")}
                          </Text>
                        </Stack>
                        <span className="cap-cluster" data-justify="end">
                          <strong className="tabular">
                            {formatMoney(row.totalCents, row.currency)}
                          </strong>
                          {canceled ? (
                            <Pill tone={row.refundDue ? "crit" : "muted"}>
                              {row.refundDue
                                ? "Paid, registration canceled: refund due"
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
                        <RowButton subject={name} id={row.id} intent="restore" label="Restore" />
                      ) : (
                        <div className="cap-cluster">
                          {row.checkedInAt ? null : (
                            <RowButton
                              subject={name}
                              id={row.id}
                              intent="checkin"
                              label="Check in"
                              primary
                            />
                          )}
                          <Disclosure
                            summary={row.paymentStatus === "unpaid" ? "Record payment" : "Change"}
                            size="sm"
                            marker="triangle"
                          >
                            <Stack gap={3}>
                              {row.paymentStatus === "unpaid" ? (
                                <Form method="post" className="cap-cluster">
                                  <input type="hidden" name="registrationId" value={row.id} />
                                  <select
                                    name="method"
                                    aria-label={`How ${name} paid`}
                                    defaultValue="check"
                                    className="cap-select method"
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
                                    placeholder="Check or invoice number"
                                    className="cap-input find"
                                  />
                                  <button
                                    type="submit"
                                    name="intent"
                                    value="paid"
                                    className="cap-btn"
                                    data-size="sm"
                                  >
                                    Mark paid<span className="cap-sr-only"> {name}</span>
                                  </button>
                                </Form>
                              ) : null}
                              <div className="cap-cluster">
                                {row.paymentStatus === "unpaid" ? (
                                  <RowButton
                                    subject={name}
                                    id={row.id}
                                    intent="waived"
                                    label="No charge"
                                  />
                                ) : (
                                  <RowButton
                                    subject={name}
                                    id={row.id}
                                    intent="unpaid"
                                    label="Mark not paid"
                                  />
                                )}
                                {row.paymentStatus === "paid" ? (
                                  <RowButton
                                    subject={name}
                                    id={row.id}
                                    intent="refunded"
                                    label="Mark refunded"
                                  />
                                ) : null}
                                {row.checkedInAt ? (
                                  <RowButton
                                    subject={name}
                                    id={row.id}
                                    intent="checkout"
                                    label="Undo check-in"
                                  />
                                ) : null}
                                <RowButton
                                  subject={name}
                                  id={row.id}
                                  intent="cancel"
                                  label="Cancel registration"
                                />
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
    </Stack>
  );
}
