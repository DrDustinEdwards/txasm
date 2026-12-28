import { useActionData } from "react-router";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { ButtonLink } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import { Panel } from "capsomer/react/panel";
import { formatDate } from "capsomer/behavior/time";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { plural } from "@drdustinedwards/site-helpers/text";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { readForm } from "@dustinedwards/site-runtime/body";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import type { Route } from "./+types/admin.editions.$editionId.payments";
import { AdminPage } from "~/components/admin-page";
import { RowAction } from "~/components/confirm-form";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { queryList, type ListSpec } from "capsomer/behavior/admin-list";
import { requireRegistrations, requireRegistrationsEdition } from "~/lib/auth.server";
import { paymentMailer } from "~/lib/notify.server";
import { createTestPayment } from "~/lib/payments/test-provider.server";
import { SIMULATION_LABELS, SIMULATIONS } from "~/lib/payments/test-simulations";
import { simulatePayment } from "~/lib/payments/test-events.server";
import { getDataAccess, getPaymentEvents, isAdmin } from "~/lib/data-access";
import { DATE_MEDIUM, DATE_TIME, TIME_OF_DAY } from "~/lib/format";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { flagLines, paymentTotals, paymentStatusLabel } from "~/lib/payment-list-view";
import { overLimit, RATES, TOO_MANY } from "~/lib/rate-limits.server";
import { pageTitle } from "~/lib/site-meta";
import { PAYMENT_ATTEMPT_LABELS } from "~/lib/vocab";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Payments"));
}

type PaymentRow = Awaited<
  ReturnType<ReturnType<typeof getDataAccess>["paymentList"]["list"]>
>[number];

const SHOW_LABELS = {
  taken: "Money Taken",
  flagged: "Needs Attention",
  refunded: "Refunded",
  disputed: "Disputes",
  untaken: "Not Taken",
} as const;

/** The table's address: ?q=&show=&sort=&dir=. */
const spec: ListSpec<PaymentRow> = {
  search: (row) =>
    `${row.payerName} ${row.payerEmail} ${row.captureId ?? ""} ${row.covers.join(" ")}`,
  filters: [
    {
      key: "show",
      label: "Show",
      options: [
        { value: "taken", label: SHOW_LABELS.taken, test: (row) => Boolean(row.taken) },
        { value: "flagged", label: SHOW_LABELS.flagged, test: (row) => row.flagged },
        {
          value: "refunded",
          label: SHOW_LABELS.refunded,
          test: (row) => row.refundedTotalCents > 0,
        },
        {
          value: "disputed",
          label: SHOW_LABELS.disputed,
          test: (row) => row.flags.dispute !== null,
        },
        { value: "untaken", label: SHOW_LABELS.untaken, test: (row) => !row.taken },
      ],
    },
  ],
  sorts: {
    paid: (row) => (row.completedAt ?? row.createdAt).getTime(),
    payer: (row) => row.payerName || row.payerEmail,
    gross: (row) => row.grossCents,
    fee: (row) => row.feeCents,
    net: (row) => row.netCents,
    refunded: (row) => row.refundedTotalCents,
  },
  sort: { key: "paid", dir: "desc" },
  perPage: 50,
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireRegistrationsEdition(request, params.editionId);
  // The list, the test-meeting flag and (for an admin) the unmatched events side by side, not one trip after another.
  const [all, testMeeting, unmatched] = await Promise.all([
    da.paymentList.list(actor, edition.id),
    da.testMeetings.find({ editionId: edition.id }),
    isAdmin(actor) ? da.paymentList.unmatched(actor) : null,
  ]);
  const { matching, rows, ...list } = queryList(all, new URL(request.url), spec);
  // Money and flag sentences are written here, so the page carries no money formatting.
  const cash = (cents: number | null, currency: string) =>
    cents === null ? "–" : formatMoney(cents, currency);
  const shown = rows.map((row) => ({
    id: row.id,
    paidOn: formatDate(row.completedAt ?? row.createdAt, DATE_MEDIUM),
    paidAt: formatDate(row.completedAt ?? row.createdAt, TIME_OF_DAY),
    payerName: row.payerName,
    payerEmail: row.payerEmail,
    covers: row.covers,
    gross: cash(row.grossCents, row.currency),
    fee: cash(row.feeCents, row.currency),
    net: cash(row.netCents, row.currency),
    refunded: cash(row.taken ? row.refundedTotalCents : null, row.currency),
    status: paymentStatusLabel(row),
    captureId: row.captureId,
    pretend: row.pretend,
    isTest: row.isTest,
    flags: flagLines(row),
    // A case that can be marked handled: a dispute that is unreported, or one resolved that still needs a look.
    caseId:
      row.flags.dispute &&
      (row.flags.unreported || (!row.flags.dispute.open && row.flags.dispute.attention))
        ? row.flags.dispute.id
        : null,
  }));
  const sums = paymentTotals(matching);
  return {
    edition,
    // A test meeting offers tools that simulate a refund, a dispute and a reversal on a Test Payment.
    testMeeting: testMeeting?.isTest === true,
    list: { ...list, rows: shown },
    totals: sums.map((own) => ({
      label: `Totals${sums.length > 1 ? ` (${own.currency.toUpperCase()})` : ""}`,
      payments: own.payments,
      gross: cash(own.grossCents, own.currency),
      fee: cash(own.feeCents, own.currency),
      net: cash(own.netCents, own.currency),
      refunded: cash(own.refundedCents, own.currency),
    })),
    withoutFee: sums.reduce((count, own) => count + own.withoutFee, 0),
    // Events that matched no payment belong to no meeting: only an admin sees them.
    unmatched: unmatched
      ? unmatched.map((event) => ({
          id: event.id,
          summary: event.summary,
          handled: event.handledAt !== null,
          received: formatDate(event.receivedAt, DATE_TIME),
          providerEventId: event.providerEventId,
        }))
      : null,
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireRegistrations(request, params.editionId);
  const { env } = context.get(cloudflareContext);
  const { paymentList } = getDataAccess(env);
  const form = await readForm(request, FORM_LIMIT);
  try {
    const intent = String(form.get("intent") ?? "");
    const simulated = SIMULATIONS.find((kind) => intent === `simulate-${kind}`);
    if (simulated) {
      if (await overLimit(env, `payment-simulate:${actor.userId}`, RATES.handled)) {
        return { error: TOO_MANY };
      }
      await simulatePayment(
        getDataAccess(env),
        getPaymentEvents(env),
        createTestPayment(),
        actor,
        params.editionId,
        String(form.get("paymentId") ?? ""),
        simulated,
        paymentMailer(env),
      );
      return { ok: "Simulated." };
    }
    if (intent !== "handled" && intent !== "case-handled") return { error: "Unknown action." };
    if (await overLimit(env, `payment-handled:${actor.userId}`, RATES.handled)) {
      return { error: TOO_MANY };
    }
    if (intent === "handled")
      await paymentList.markHandled(actor, String(form.get("eventId") ?? ""));
    else await paymentList.handleDispute(actor, String(form.get("caseId") ?? ""));
  } catch (error) {
    return formError(error);
  }
  return { ok: "Saved." };
}

type Shown = Route.ComponentProps["loaderData"]["list"]["rows"][number];

export default function EditionPayments({ loaderData }: Route.ComponentProps) {
  const { edition, testMeeting, list, totals, withoutFee, unmatched } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const base = `/admin/editions/${edition.id}/payments`;
  const columns: AdminListColumn<Shown>[] = [
    {
      key: "payer",
      header: "Payer",
      sortable: true,
      cell: (row) => (
        <>
          {row.payerName || row.payerEmail}
          {row.payerName ? <span className="sub">{row.payerEmail}</span> : null}
          <span className="sub phone-sub">{row.paidOn}</span>
        </>
      ),
    },
    {
      key: "paid",
      header: "Paid On",
      sortable: true,
      cell: (row) => (
        <>
          <span className="nowrap">{row.paidOn}</span>
          <span className="sub nowrap">{row.paidAt}</span>
        </>
      ),
    },
    {
      key: "covered",
      header: "Covered",
      drop: 2,
      cell: (row) => (
        <div className="payment-covers">
          {row.covers.slice(0, 3).join("; ")}
          {row.covers.length > 3 ? ` and ${row.covers.length - 3} more` : ""}
        </div>
      ),
    },
    {
      key: "gross",
      header: "Gross",
      num: true,
      sortable: true,
      phone: "key",
      cell: (row) => row.gross,
    },
    {
      key: "fee",
      header: "Fee",
      num: true,
      sortable: true,
      drop: 1,
      cell: (row) => row.fee,
    },
    {
      key: "net",
      header: "Net",
      num: true,
      sortable: true,
      drop: 1,
      cell: (row) => row.net,
    },
    {
      key: "refunded",
      header: "Refunded",
      num: true,
      sortable: true,
      drop: 2,
      cell: (row) => row.refunded,
    },
    {
      key: "status",
      header: "Status",
      phone: "status",
      cell: (row) =>
        row.flags.length === 0 ? (
          row.status
        ) : (
          <div className="payment-flags">
            {row.status}
            {row.flags.map((line) => (
              <Text key={line} size="small" tone="crit">
                {line}
              </Text>
            ))}
            {row.caseId ? (
              <RowAction intent="case-handled" fields={{ caseId: row.caseId }} variant="default">
                Mark Handled
              </RowAction>
            ) : null}
          </div>
        ),
    },
    {
      key: "capture",
      header: "Transaction",
      drop: 2,
      cell: (row) => (
        <span className="cap-cluster">
          {row.pretend ? <Pill tone="info">Test Payment</Pill> : null}
          {!row.pretend && row.isTest ? <Pill tone="warn">Real Payment</Pill> : null}
          {row.captureId ?? "–"}
        </span>
      ),
    },
    ...(testMeeting
      ? [
          {
            key: "simulate",
            header: "Test Tools",
            drop: 2 as const,
            cell: (row: Shown) =>
              row.pretend && row.status === PAYMENT_ATTEMPT_LABELS.completed ? (
                <span className="cap-cluster">
                  {SIMULATIONS.map((kind) => (
                    <RowAction
                      key={kind}
                      intent={`simulate-${kind}`}
                      fields={{ paymentId: row.id }}
                    >
                      {SIMULATION_LABELS[kind]}
                    </RowAction>
                  ))}
                </span>
              ) : (
                "–"
              ),
          },
        ]
      : []),
  ];
  return (
    <AdminPage
      title="Payments"
      edition={edition}
      parent={{ label: "Registrations", href: `/admin/editions/${edition.id}/registrations` }}
      actions={
        <ButtonLink to={`${base}/export`} reloadDocument>
          Download Spreadsheet
        </ButtonLink>
      }
    >
      <FormStatus status={status} />
      <AdminList
        base={base}
        spec={spec}
        view={list}
        columns={columns}
        caption="Payments"
        noun="payments"
        searchLabel="Search Payments"
        rowName={(row) => row.payerName || row.payerEmail}
        empty={<Empty kind="nothing-yet" title="No payment has been started for this meeting." />}
        foot={totals.map((own) => (
          <tr key={own.label}>
            <th scope="row">{own.label}</th>
            <td>{plural(own.payments, "payment")}</td>
            <td />
            <td data-num>{own.gross}</td>
            <td data-num>{own.fee}</td>
            <td data-num>{own.net}</td>
            <td data-num>{own.refunded}</td>
            <td />
            <td />
            {testMeeting ? <td /> : null}
          </tr>
        ))}
      />
      {list.all > 0 ? (
        <Text size="small" tone="muted">
          Fee and net are the figures PayPal reported when it took the payment; a refund after that
          does not change them. Totals are kept apart for each currency.
          {withoutFee > 0
            ? ` ${plural(withoutFee, "payment")} show a dash: no fee is on file. The site asks PayPal for missing ones a few at a time, once a day for each payment.`
            : ""}
        </Text>
      ) : null}

      {unmatched ? (
        <Panel title="Events That Matched No Payment">
          {unmatched.length === 0 ? (
            <Text>No unplaced event.</Text>
          ) : (
            <ul className="divided" aria-label="Events That Matched No Payment">
              {unmatched.map((event) => (
                <li key={event.id} className="row-pad">
                  <Stack gap={1}>
                    <div className="cap-spread">
                      <Text as="span">{event.summary}</Text>
                      {event.handled ? (
                        <Pill tone="ok">Handled</Pill>
                      ) : (
                        <RowAction intent="handled" fields={{ eventId: event.id }}>
                          Mark Handled
                        </RowAction>
                      )}
                    </div>
                    <Text as="span" size="small" tone="muted">
                      Received {event.received}. PayPal event {event.providerEventId}.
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
