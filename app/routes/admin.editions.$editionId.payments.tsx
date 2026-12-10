import { useActionData } from "react-router";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { ButtonLink } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import { Panel } from "capsomer/react/panel";
import { DataTable } from "capsomer/react/table";
import { formatDate } from "capsomer/behavior/time";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { plural } from "@drdustinedwards/site-helpers/text";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { readForm } from "@dustinedwards/site-runtime/body";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import "capsomer/table.css";
import type { Route } from "./+types/admin.editions.$editionId.payments";
import { AdminPage } from "~/components/admin-page";
import { RowAction } from "~/components/confirm-form";
import { findList, PageFind } from "~/components/page-find";
import { requireRegistrations, requireRegistrationsEdition } from "~/lib/auth.server";
import { getDataAccess, isAdmin } from "~/lib/data-access";
import { DATE_TIME } from "~/lib/format";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { flagLines, paymentTotals } from "~/lib/payment-list-view";
import { overLimit, RATES, TOO_MANY } from "~/lib/rate-limits.server";
import { pageTitle } from "~/lib/site-meta";
import { PAYMENT_ATTEMPT_LABELS } from "~/lib/vocab";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Payments"));
}

const SHOWS = ["all", "flagged", "refunded", "disputed", "untaken"] as const;
const SHOW_LABELS: Record<(typeof SHOWS)[number], string> = {
  all: "Money Taken",
  flagged: "Needs Attention",
  refunded: "Refunded",
  disputed: "Disputes",
  untaken: "Not Taken",
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireRegistrationsEdition(request, params.editionId);
  const all = await da.paymentList.list(actor, edition.id);
  const { rows, ...list } = findList(all, new URL(request.url), {
    shows: SHOWS,
    keep: {
      all: (row) => row.taken,
      flagged: (row) => row.flagged,
      refunded: (row) => row.refundedTotalCents > 0,
      disputed: (row) => row.flags.dispute !== null,
      untaken: (row) => !row.taken,
    },
    text: (row) =>
      `${row.payerName} ${row.payerEmail} ${row.captureId ?? ""} ${row.covers.join(" ")}`,
    perPage: Math.max(all.length, 1),
  });
  return {
    edition,
    rows,
    ...list,
    totals: paymentTotals(rows),
    everyPayment: all.length,
    // Events that matched no payment belong to no meeting: only an admin sees them.
    unmatched: isAdmin(actor) ? await da.paymentList.unmatched(actor) : null,
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireRegistrations(request, params.editionId);
  const { env } = context.get(cloudflareContext);
  const { paymentList } = getDataAccess(env);
  const form = await readForm(request, FORM_LIMIT);
  try {
    if (String(form.get("intent") ?? "") !== "handled") return { error: "Unknown action." };
    if (await overLimit(env, `register:${actor.userId}`, RATES.register))
      return { error: TOO_MANY };
    await paymentList.markHandled(actor, String(form.get("eventId") ?? ""));
  } catch (error) {
    return formError(error);
  }
  return { ok: "Saved." };
}

export default function EditionPayments({ loaderData }: Route.ComponentProps) {
  const { edition, rows, q, show, counts, everyPayment, totals, unmatched } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const base = `/admin/editions/${edition.id}/payments`;
  const currency = rows[0]?.currency ?? "usd";
  const money = (cents: number | null, own = currency) =>
    cents === null ? "–" : formatMoney(cents, own);
  return (
    <AdminPage
      title="Payments"
      edition={edition}
      parent={{ label: "Registrations", href: `/admin/editions/${edition.id}/registrations` }}
      actions={
        <ButtonLink to={`${base}/export`} size="sm" reloadDocument>
          Download spreadsheet
        </ButtonLink>
      }
    >
      <FormStatus status={status} />
      {everyPayment === 0 ? (
        <Empty kind="nothing-yet" title="No payment has been started for this meeting." />
      ) : (
        <>
          <PageFind
            base={base}
            q={q}
            show={show}
            labelFor="Find a payer, a registration or a PayPal transaction"
            placeholder="Find a payer, a registration or a PayPal transaction"
            shows={SHOWS.map((key) => ({ key, label: SHOW_LABELS[key], count: counts[key] }))}
          />
          <DataTable
            caption="Payments"
            captionHidden
            reflow
            rows={rows}
            rowKey={(row) => row.id}
            empty="No payment matches."
            columns={[
              {
                key: "paid",
                header: "Paid On",
                sortBy: (row) => (row.completedAt ?? row.createdAt).getTime(),
                cell: (row) => formatDate(row.completedAt ?? row.createdAt, DATE_TIME),
              },
              {
                key: "payer",
                header: "Payer",
                cell: (row) => (
                  <>
                    <strong>{row.payerName || row.payerEmail}</strong>
                    {row.payerName ? <div>{row.payerEmail}</div> : null}
                  </>
                ),
              },
              {
                key: "covered",
                header: "Covered",
                cell: (row) => (
                  <>
                    {row.covers.slice(0, 3).join("; ")}
                    {row.covers.length > 3 ? ` and ${row.covers.length - 3} more` : ""}
                  </>
                ),
              },
              {
                key: "gross",
                header: "Gross",
                num: true,
                sortBy: (row) => row.grossCents ?? -1,
                cell: (row) => money(row.grossCents, row.currency),
              },
              {
                key: "fee",
                header: "PayPal Fee",
                num: true,
                sortBy: (row) => row.feeCents ?? -1,
                cell: (row) => money(row.feeCents, row.currency),
              },
              {
                key: "net",
                header: "Net",
                num: true,
                sortBy: (row) => row.netCents ?? -1,
                cell: (row) => money(row.netCents, row.currency),
              },
              {
                key: "refunded",
                header: "Refunded",
                num: true,
                sortBy: (row) => row.refundedTotalCents,
                cell: (row) => money(row.taken ? row.refundedTotalCents : null, row.currency),
              },
              {
                key: "status",
                header: "Status",
                cell: (row) => PAYMENT_ATTEMPT_LABELS[row.status],
              },
              { key: "capture", header: "PayPal Transaction", cell: (row) => row.captureId ?? "–" },
              {
                key: "flags",
                header: "Flags",
                cell: (row) => (
                  <span className="cap-cluster">
                    {flagLines(row).map((line) => (
                      <Pill key={line} tone="crit">
                        {line}
                      </Pill>
                    ))}
                  </span>
                ),
              },
            ]}
            foot={
              <tr>
                <th scope="row">Totals</th>
                <td />
                <td>{plural(rows.length, "payment")}</td>
                <td data-num>{money(totals.grossCents)}</td>
                <td data-num>{money(totals.feeCents)}</td>
                <td data-num>{money(totals.netCents)}</td>
                <td data-num>{money(totals.refundedCents)}</td>
                <td />
                <td />
                <td />
              </tr>
            }
          />
          {totals.withoutFee > 0 ? (
            <Text size="small" tone="muted">
              {plural(totals.withoutFee, "payment")} show a dash for the fee and net. They were
              recorded before PayPal's fee was kept; the site asks PayPal for them within a day.
            </Text>
          ) : null}
        </>
      )}

      {unmatched ? (
        <Panel title="Events That Matched No Payment">
          {unmatched.length === 0 ? (
            <Text>No unplaced event.</Text>
          ) : (
            <ul className="divided" aria-label="Events that matched no payment">
              {unmatched.map((event) => (
                <li key={event.id} className="row-pad">
                  <Stack gap={1}>
                    <div className="cap-spread">
                      <Text as="span">{event.summary}</Text>
                      {event.handledAt ? (
                        <Pill tone="ok">Handled</Pill>
                      ) : (
                        <RowAction intent="handled" fields={{ eventId: event.id }}>
                          Mark Handled
                        </RowAction>
                      )}
                    </div>
                    <Text as="span" size="small" tone="muted">
                      Received {formatDate(event.receivedAt, DATE_TIME)}. PayPal event{" "}
                      {event.providerEventId}.
                    </Text>
                  </Stack>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      ) : null}
    </AdminPage>
  );
}
