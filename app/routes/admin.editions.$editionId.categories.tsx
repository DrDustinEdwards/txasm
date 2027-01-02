import { Field } from "capsomer/react/field";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { data, useActionData } from "react-router";
import { Panel } from "capsomer/react/panel";
import { ButtonLink } from "capsomer/react/link";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { queryList, type ListSpec } from "capsomer/behavior/admin-list";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { AdminPage } from "~/components/admin-page";
import type { Route } from "./+types/admin.editions.$editionId.categories";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea } from "~/lib/auth.server";
import { can, getDataAccess } from "~/lib/data-access";
import { IntentForm } from "~/components/intent-form";
import { formatDeadline } from "~/lib/format";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { NativeSelect } from "capsomer/react/select-native";
import { FEE_TYPE_LABELS, feeType, isAttendeeType, type FeeType } from "~/lib/fee-types";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Fees"));
}

type Fee = Awaited<
  ReturnType<ReturnType<typeof getDataAccess>["registrationCategories"]["listForEdition"]>
>[number];

const FEE_TYPE_ORDER: FeeType[] = ["attendance", "sponsor", "addon"];

/** The table's address: ?kind=&sort=&dir=. A meeting has a few fees, so there is no search box or paging to speak of. */
const spec: ListSpec<Fee> = {
  filters: [
    {
      key: "kind",
      label: "Show",
      options: [
        { value: "all", label: "All Fees", test: () => true },
        {
          value: "attendance",
          label: "Registration Types",
          test: isAttendeeType,
        },
        { value: "sponsor", label: "Sponsor Levels", test: (fee) => fee.sponsor },
        { value: "addon", label: "Add-Ons", test: (fee) => fee.kind === "addon" },
      ],
    },
  ],
  sorts: {
    // Registration types first, then sponsor levels, then add-ons, each in the order the meeting set.
    order: (fee) => FEE_TYPE_ORDER.indexOf(feeType(fee)) * 1_000_000 + fee.sortOrder,
    label: (fee) => fee.label,
    amount: (fee) => fee.amountCents,
  },
  sort: { key: "order", dir: "asc" },
  perPage: 50,
};

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireArea(request, "registrations", params.editionId);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [edition, fees, editions] = await Promise.all([
    da.editions.getById(actor, params.editionId),
    da.registrationCategories.listForEdition(actor, params.editionId),
    // A test meeting's chair sets its fees without the list of other meetings to copy from.
    can(actor, "registrations") ? da.editions.list(actor) : [],
  ]);
  const { matching: _matching, ...list } = queryList(fees, new URL(request.url), spec);
  // Amounts arrive as text: the shared money module stays out of the browser.
  const shown = list.rows.map((fee) => ({
    ...fee,
    amountText: formatMoney(fee.amountCents, fee.currency),
    earlyText:
      fee.earlyAmountCents !== null && fee.earlyUntil
        ? `${formatMoney(fee.earlyAmountCents, fee.currency)} until ${formatDeadline(fee.earlyUntil)}`
        : null,
  }));
  return {
    edition: { id: edition.id, name: edition.name },
    list: { ...list, rows: shown },
    others: editions
      .filter((e) => e.id !== params.editionId)
      .map((e) => ({ id: e.id, name: e.name })),
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "registrations", params.editionId);
  const form = await readForm(request, FORM_LIMIT);
  const da = getDataAccess(context.get(cloudflareContext).env);
  try {
    switch (form.get("intent")) {
      case "copy":
        await da.registrationCategories.copyFrom(
          actor,
          params.editionId,
          String(form.get("fromEditionId") ?? ""),
        );
        return { ok: "Fees copied." };
      default:
        return data({ error: "Unknown action." }, { status: 400 });
    }
  } catch (error) {
    return formError(error);
  }
}

export default function EditionFees({ loaderData }: Route.ComponentProps) {
  const { edition, list, others } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);

  const columns: AdminListColumn<(typeof list.rows)[number]>[] = [
    {
      key: "label",
      header: "Fee",
      sortable: true,
      cell: (fee) => (
        <>
          {fee.label}
          {fee.description ? <span className="sub">{fee.description}</span> : null}
        </>
      ),
    },
    {
      key: "kind",
      header: "Type",
      drop: 2,
      cell: (fee) => FEE_TYPE_LABELS[feeType(fee)],
    },
    {
      key: "amount",
      header: "Price",
      sortable: true,
      num: true,
      phone: "key",
      cell: (fee) => <span className="money">{fee.amountText}</span>,
    },
    { key: "early", header: "Early Price", drop: 1, cell: (fee) => fee.earlyText ?? "–" },
    {
      key: "capacity",
      header: "Limit",
      num: true,
      drop: 2,
      cell: (fee) => fee.capacity ?? "–",
    },
    {
      key: "status",
      header: "Status",
      phone: "status",
      cell: (fee) => (
        <span className="cap-cluster">
          {fee.realPayment ? <Pill tone="warn">Real Payment</Pill> : null}
          <Pill tone={fee.active ? "ok" : "muted"}>{fee.active ? "Offered" : "Not Offered"}</Pill>
        </span>
      ),
    },
  ];

  return (
    <AdminPage
      title="Fees"
      edition={edition}
      actions={
        <ButtonLink to={`/admin/editions/${edition.id}/categories/new`} variant="primary">
          Add Fee
        </ButtonLink>
      }
    >
      <FormStatus status={status} />

      <AdminList
        base={`/admin/editions/${edition.id}/categories`}
        spec={spec}
        view={list}
        columns={columns}
        caption="Fees"
        noun="fees"
        searchLabel="Search Fees"
        rowName={(fee) => fee.label}
        rowAction={(fee) => (
          <ButtonLink to={`/admin/editions/${edition.id}/categories/${fee.id}`} size="sm">
            Edit<span className="cap-sr-only"> {fee.label}</span>
          </ButtonLink>
        )}
        empty={<Empty kind="nothing-yet" title="No fees yet." />}
      />

      {list.all === 0 && others.length > 0 ? (
        <Panel title="Copy Another Meeting's Fees">
          <IntentForm intent="copy" submit="Copy Fees" size="sm">
            <Field label="Meeting" id="fromEditionId">
              <NativeSelect
                id="fromEditionId"
                name="fromEditionId"
                options={others.map((e) => ({ value: e.id, label: e.name }))}
              />
            </Field>
          </IntentForm>
        </Panel>
      ) : null}
    </AdminPage>
  );
}
