import { useActionData } from "react-router";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Empty } from "capsomer/react/empty";
import { ButtonLink, Link, routerRenderLink } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import { StatTile, StatTiles } from "capsomer/react/stat-tile";
import "capsomer/stat-tile.css";
import "~/styles/admin-home.css";
import { formatDate } from "capsomer/behavior/time";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { plural } from "@drdustinedwards/site-helpers/text";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import type { Route } from "./+types/admin.editions.$editionId.registrations";
import { AdminAction } from "~/components/admin-action";
import { AdminPage } from "~/components/admin-page";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { PageMenu } from "~/components/page-menu";
import { RowAction } from "~/components/confirm-form";
import { requireRegistrationsEdition } from "~/lib/auth.server";
import type { getDataAccess } from "~/lib/data-access";
import { DATE_MEDIUM } from "~/lib/format";
import { queryList, type ListSpec } from "capsomer/behavior/admin-list";
import { registrationStatus } from "~/lib/registration-status";
import { owesRefund, summarizeRegistrations } from "~/lib/registration-summary";
import { registrationAction } from "~/lib/registration-actions.server";
import { RegistrationNeeds } from "~/components/registration-needs";
import { registrationNeeds } from "~/lib/registration-needs";
import { isChair } from "~/lib/data-access";
import { pageTitle } from "~/lib/site-meta";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Registrations"));
}

type Row = Awaited<
  ReturnType<ReturnType<typeof getDataAccess>["registrations"]["listForEdition"]>
>[number];

type ShownRow = Row & { totalText: string; balanceText: string };

/** The list's search, filter and sorts: the address holds all of it (?q=&show=&sort=&dir=&page=). */
const spec: ListSpec<Row> = {
  search: (row) =>
    `${row.firstName} ${row.lastName} ${row.email} ${row.institution ?? ""} ${row.categoryLabel}`,
  filters: [
    {
      key: "show",
      label: "Show",
      options: [
        { value: "all", label: "Everyone", test: () => true },
        { value: "unpaid", label: "Balance Due", test: (row) => row.balanceCents > 0 },
        { value: "refund", label: "Refund Due", test: owesRefund },
        {
          value: "arriving",
          label: "Not Checked In",
          test: (row) => row.status === "active" && !row.checkedInAt,
        },
        {
          value: "arrived",
          label: "Checked In",
          test: (row) => row.status === "active" && !!row.checkedInAt,
        },
        { value: "canceled", label: "Canceled", test: (row) => row.status === "canceled" },
      ],
    },
  ],
  sorts: {
    name: (row) => `${row.lastName} ${row.firstName}`,
    type: (row) => row.categoryLabel,
    total: (row) => row.totalCents,
    balance: (row) => (row.status === "active" ? row.balanceCents : null),
    status: (row) => registrationStatus(row).rank,
    checkedIn: (row) => row.checkedInAt?.getTime() ?? null,
    registered: (row) => row.createdAt.getTime(),
  },
  sort: { key: "name", dir: "asc" },
  perPage: 50,
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireRegistrationsEdition(request, params.editionId);
  const all = await da.registrations.listForEdition(actor, edition.id);
  const view = queryList(all, new URL(request.url), spec);
  const { matching: _matching, rows, ...rest } = view;
  const summary = summarizeRegistrations(all);
  // Amounts arrive as text: formatting here keeps the shared money module out of this route's browser chunk, so it
  // stays in the one chunk the public registration pages load.
  const money = (cents: number) => formatMoney(cents, summary.currency);
  const shown = rows.map((row) => ({
    ...row,
    totalText: money(row.totalCents),
    balanceText: money(row.balanceCents),
  }));
  return {
    edition,
    list: { ...rest, rows: shown },
    // Counts for planning, over every registration (not the table's page or filter); the dietary and access answers
    // only for the meeting's chair (an admin counts), who alone gets them in the rows.
    needs: registrationNeeds(all, isChair(actor, edition.id)),
    summary: {
      ...summary,
      receivedText: money(summary.received),
      billedText: money(summary.billed),
      owedText: money(summary.owed),
    },
  };
}

export async function action(args: Route.ActionArgs) {
  return registrationAction(args);
}

export default function EditionRegistrations({ loaderData }: Route.ComponentProps) {
  const { edition, list, summary, needs } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const base = `/admin/editions/${edition.id}/registrations`;

  const columns: AdminListColumn<ShownRow>[] = [
    {
      key: "name",
      header: "Name",
      sortable: true,
      cell: (row) => (
        <>
          <Link to={`${base}/${row.id}`}>
            {row.lastName}, {row.firstName}
          </Link>
          <span className="sub">{row.institution ?? row.email}</span>
        </>
      ),
    },
    {
      key: "type",
      header: "Registration",
      sortable: true,
      drop: 1,
      cell: (row) => row.categoryLabel,
    },
    {
      key: "total",
      header: "Total",
      sortable: true,
      num: true,
      phone: "key",
      cell: (row) => <span className="money">{row.totalText}</span>,
    },
    {
      key: "balance",
      header: "Balance",
      sortable: true,
      num: true,
      drop: 2,
      cell: (row) =>
        row.status === "active" && row.balanceCents > 0 ? (
          <span className="money">{row.balanceText}</span>
        ) : (
          "–"
        ),
    },
    {
      key: "status",
      header: "Status",
      sortable: true,
      phone: "status",
      cell: (row) => {
        const state = registrationStatus(row);
        return <Pill tone={state.tone}>{state.label}</Pill>;
      },
    },
    {
      key: "checkedIn",
      header: "Checked In",
      sortable: true,
      drop: 1,
      cell: (row) => (
        <span className="nowrap">
          {row.checkedInAt ? formatDate(row.checkedInAt, DATE_MEDIUM) : "–"}
        </span>
      ),
    },
  ];

  // One visible action per row: what most likely needs doing to this registration. The rest is on its page.
  const rowAction = (row: Row) => {
    const name = `${row.firstName} ${row.lastName}`;
    if (row.status === "canceled") {
      return row.refundDue ? (
        <ButtonLink to={`${base}/${row.id}#refund`} size="sm">
          Record Refund<span className="cap-sr-only"> for {name}</span>
        </ButtonLink>
      ) : null;
    }
    if (owesRefund(row)) {
      return (
        <ButtonLink to={`${base}/${row.id}#refund`} size="sm">
          Record Refund<span className="cap-sr-only"> for {name}</span>
        </ButtonLink>
      );
    }
    if (row.balanceCents > 0) {
      return (
        <ButtonLink to={`${base}/${row.id}#payment`} size="sm">
          Record Payment<span className="cap-sr-only"> for {name}</span>
        </ButtonLink>
      );
    }
    if (!row.checkedInAt) {
      return (
        <RowAction intent="checkin" fields={{ registrationId: row.id }} variant="default">
          Check In<span className="cap-sr-only"> {name}</span>
        </RowAction>
      );
    }
    return null;
  };

  const tile = (
    label: string,
    figure: string | number,
    to: string,
    extra: { detail?: string; warn?: boolean } = {},
  ) => (
    <StatTile
      href={to}
      renderLink={routerRenderLink}
      figure={figure}
      label={label}
      detail={extra.detail}
      tone={extra.warn ? "warn" : undefined}
    />
  );

  return (
    <AdminPage
      title="Registrations"
      edition={edition}
      actions={
        <>
          <ButtonLink to={`${base}/new`} variant="primary">
            Add Registration
          </ButtonLink>
          <ButtonLink to={`/admin/editions/${edition.id}/check-in`}>Open Check-In Desk</ButtonLink>
          <PageMenu
            items={[
              { label: "Email Everyone Registered", href: `${base}/email` },
              { label: "Download Spreadsheet", href: `${base}/export` },
              { label: "Download Name Badges", href: `/admin/editions/${edition.id}/badges` },
              { label: "Payments", href: `/admin/editions/${edition.id}/payments` },
            ]}
          />
        </>
      }
    >
      <FormStatus status={status} />
      {list.all > 0 ? (
        <StatTiles label="Registration figures" layout="balanced">
          {tile("Registered", summary.active, base)}
          {tile("Canceled", summary.registered - summary.active, `${base}?show=canceled`)}
          {tile("Received", summary.receivedText, base, {
            detail: `${summary.billedText} billed`,
          })}
          {tile("Balance Due", summary.owedText, `${base}?show=unpaid`, {
            detail: plural(summary.owing, "registration"),
            warn: summary.owing > 0,
          })}
          {tile("Refunds Due", summary.refundsDue, `${base}?show=refund`, {
            warn: summary.refundsDue > 0,
          })}
          {tile("Checked In", summary.arrived, `${base}?show=arrived`, {
            detail: `of ${summary.active}`,
          })}
        </StatTiles>
      ) : null}
      <Stack gap={3}>
        <AdminList
          base={base}
          spec={spec}
          view={list}
          columns={columns}
          caption="Registrations"
          noun="registrations"
          searchLabel="Search Registrations"
          rowName={(row) => `${row.firstName} ${row.lastName}`}
          rowAction={rowAction}
          empty={
            <Empty
              kind="nothing-yet"
              title="Nobody has registered yet."
              action={
                <AdminAction to={`/admin/editions/${edition.id}/categories`} button>
                  Set the Fees
                </AdminAction>
              }
            />
          }
          bulk={{
            id: "registration-bulk",
            action: base,
            actions: [
              { id: "bulkCheckin", label: "Check In", submit: true },
              {
                id: "export",
                label: "Export Selected",
                handOff: (items) =>
                  window.location.assign(
                    `${base}/export?${new URLSearchParams(items.map((item) => ["ids", item.id]))}`,
                  ),
              },
            ],
          }}
        />
      </Stack>
      <RegistrationNeeds needs={needs} />
    </AdminPage>
  );
}
