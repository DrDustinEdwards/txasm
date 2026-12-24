import type { ReactNode } from "react";
import { useActionData } from "react-router";
import { env } from "cloudflare:workers";
import { Empty } from "capsomer/react/empty";
import { MoneyField } from "capsomer/react/field";
import { ButtonLink, Link } from "capsomer/react/link";
import { StatTile, StatTiles } from "capsomer/react/stat-tile";
import { Table } from "capsomer/react/table";
import { Text } from "capsomer/react/text";
import "capsomer/stat-tile.css";
import "capsomer/table.css";
import "~/styles/admin-home.css";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import type { Route } from "./+types/admin.editions.$editionId.planning.budget";
import { AdminForm } from "~/components/admin-form";
import {
  AddPanel,
  FormSection,
  PanelButton,
  useAddPanel,
  useEditPanels,
} from "~/components/form-layout";
import { IntentForm } from "~/components/intent-form";
import { LineFields } from "~/components/plan-fields";
import { PlanEditor, PlanningPage, PlanSection } from "~/components/planning-page";
import { EditToggle } from "~/components/row-edit";
import { requireMeetingRead } from "~/lib/auth.server";
import { getDataAccess, runsRegistrations } from "~/lib/data-access";
import { errorFor, fieldErrorsOf } from "~/lib/field-errors";
import { runAdminIntent } from "~/lib/form.server";
import { paymentTotals } from "~/lib/payment-list-view";
import { registrationIncome, sumLines } from "~/lib/planning";
import { planForm, planMeeting, readEstimate, readLine } from "~/lib/planning-form.server";
import { pageTitle } from "~/lib/site-meta";
import { DEFAULT_CURRENCY } from "~/lib/vocab";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Planning Budget"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor } = await requireMeetingRead(request, params.editionId);
  const da = getDataAccess(env);
  const sees = runsRegistrations(actor, params.editionId);
  const [edition, { lines, registrationExpectedCents }, registrations, payments] =
    await Promise.all([
      planMeeting(actor, params.editionId),
      da.planning.budget(actor, params.editionId),
      sees ? da.registrations.listForEdition(actor, params.editionId) : null,
      sees ? da.paymentList.list(actor, params.editionId) : null,
    ]);
  const income = registrations && registrationIncome(registrations);
  // What PayPal kept from each payment, as the Payments page adds it up.
  const fees = payments
    ? paymentTotals(payments).reduce((total, own) => total + own.feeCents, 0)
    : 0;
  // Until someone types an estimate, what is billed so far stands in for it.
  const registration = income && {
    expectedCents: registrationExpectedCents ?? income.billed,
    actualCents: income.received,
  };
  const of = (kind: "income" | "expense") => lines.filter((line) => line.kind === kind);
  const incomeSums = sumLines([...of("income"), ...(registration ? [registration] : [])]);
  const expenseSums = sumLines([...of("expense"), { expectedCents: null, actualCents: fees }]);
  // Amounts arrive as text (the shared money module stays out of the browser), with cents only when some amount has
  // them, so the columns stay narrow on a phone and still line up.
  const all = [
    ...lines.flatMap((line) => [line.expectedCents, line.actualCents]),
    registration?.expectedCents,
    registration?.actualCents,
    income?.due,
    fees,
  ];
  const digits = all.every((cents) => (cents ?? 0) % 100 === 0) ? 0 : 2;
  const cash = (cents: number) => formatMoney(cents, DEFAULT_CURRENCY, { digits });
  const texts = (amounts: { expectedCents: number | null; actualCents: number | null }) => ({
    expectedText: amounts.expectedCents === null ? null : cash(amounts.expectedCents),
    actualText: amounts.actualCents === null ? null : cash(amounts.actualCents),
  });
  const totals = (sums: typeof incomeSums) => ({
    expected: cash(sums.expected),
    actual: cash(sums.actual),
  });
  const shown = (kind: "income" | "expense") =>
    of(kind).map((line) => ({ ...line, ...texts(line) }));
  return {
    edition,
    now: Date.now(),
    empty: lines.length === 0,
    income: shown("income"),
    expenses: shown("expense"),
    registration: registration && {
      ...texts(registration),
      estimateCents: registrationExpectedCents,
      dueText: income.due > 0 ? cash(income.due) : null,
    },
    feesText: fees > 0 ? cash(fees) : null,
    totals: {
      income: totals(incomeSums),
      expense: totals(expenseSums),
      balance: totals({
        expected: incomeSums.expected - expenseSums.expected,
        actual: incomeSums.actual - expenseSums.actual,
      }),
      overspent: incomeSums.actual < expenseSums.actual,
    },
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const { editionId } = params;
  const { actor, planning, form, id, suffix, intent, back } = await planForm(request, editionId);
  return runAdminIntent(intent, back, {
    "save-line": () => planning.saveLine(actor, editionId, id, readLine(form, suffix)),
    "remove-line": () => planning.removeLine(actor, editionId, id ?? ""),
    load: () => planning.loadLines(actor, editionId),
    estimate: () => planning.setRegistrationEstimate(actor, editionId, readEstimate(form)),
  });
}

type Line = Route.ComponentProps["loaderData"]["income"][number];
const REGISTRATION = "registration";

/** A budget table's row: what it is for, the two amounts, its Edit button, and its form on a row of its own below. */
function BudgetRow({
  name,
  label,
  note,
  expected,
  actual,
  open,
  onToggle,
  editor,
}: {
  name: string;
  label: ReactNode;
  note?: ReactNode;
  expected: string | null;
  actual: string | null;
  open?: boolean;
  onToggle?: () => void;
  editor?: ReactNode;
}) {
  return (
    <>
      <tr>
        <th scope="row">
          {label}
          {note ? <span className="plan-note">{note}</span> : null}
        </th>
        <td data-num>{expected ?? "–"}</td>
        <td data-num>{actual ?? "–"}</td>
        <td>
          {onToggle ? <EditToggle open={open ?? false} onToggle={onToggle} subject={name} /> : null}
        </td>
      </tr>
      {open ? (
        <tr>
          <td colSpan={4}>{editor}</td>
        </tr>
      ) : null}
    </>
  );
}

export default function PlanningBudget({ loaderData }: Route.ComponentProps) {
  const { edition, now, empty, income, expenses, registration, feesText, totals } = loaderData;
  const actionData = useActionData<typeof action>();
  const { open, toggle } = useEditPanels(actionData);
  const add = useAddPanel(actionData);
  const errors = fieldErrorsOf(actionData);
  const base = `/admin/editions/${edition.id}`;

  const rowsOf = (lines: Line[]) =>
    lines.map((line) => (
      <BudgetRow
        key={line.id}
        name={line.label}
        label={line.label}
        note={line.note}
        expected={line.expectedText}
        actual={line.actualText}
        open={open.has(line.id)}
        onToggle={() => toggle(line.id)}
        editor={
          <PlanEditor
            id={line.id}
            name={line.label}
            noun="Line"
            kind="line"
            onCancel={() => toggle(line.id)}
            errors={errors}
            post={actionData}
          >
            <LineFields row={line} errors={errors} />
          </PlanEditor>
        }
      />
    ));

  const table = (
    id: string,
    title: string,
    sums: { expected: string; actual: string },
    rows: ReactNode,
  ) => (
    <PlanSection id={id} title={title}>
      <Table caption={title} captionHidden tableClassName="plan-budget">
        <thead>
          <tr>
            <th scope="col">Line</th>
            <th scope="col" data-num>
              Expected
            </th>
            <th scope="col" data-num>
              Actual
            </th>
            <th scope="col">
              <span className="cap-sr-only">Edit</span>
            </th>
          </tr>
        </thead>
        <tbody>{rows}</tbody>
        <tfoot>
          <tr>
            <th scope="row">Total</th>
            <td data-num>{sums.expected}</td>
            <td data-num>{sums.actual}</td>
            <td />
          </tr>
        </tfoot>
      </Table>
    </PlanSection>
  );

  return (
    <PlanningPage
      edition={edition}
      tab="budget"
      now={now}
      post={actionData}
      actions={
        <PanelButton panel={add} primary>
          Add Line
        </PanelButton>
      }
    >
      <AddPanel open={add.open} title="Add Line" id="add-line">
        <AdminForm
          intent="save-line"
          submit="Add Line"
          busy="Adding..."
          onCancel={add.hide}
          errors={errors}
          scope="-new"
          post={actionData}
        >
          <LineFields errors={errors} />
        </AdminForm>
      </AddPanel>

      <StatTiles label="Budget totals" layout="balanced">
        <StatTile
          figure={totals.income.actual}
          label="Income"
          detail={`${totals.income.expected} expected`}
        />
        <StatTile
          figure={totals.expense.actual}
          label="Expenses"
          detail={`${totals.expense.expected} expected`}
        />
        <StatTile
          figure={totals.balance.actual}
          label="Balance"
          detail={`${totals.balance.expected} expected`}
          tone={totals.overspent ? "warn" : undefined}
        />
      </StatTiles>

      {empty ? (
        <Empty
          kind="nothing-yet"
          title="No budget lines yet."
          action={
            <div className="cap-cluster plan-start">
              <IntentForm intent="load" submit="Load Common Lines" busy="Loading..." size="sm" />
              <ButtonLink to={`${base}/planning?copy=1`} size="sm">
                Copy Another Meeting
              </ButtonLink>
            </div>
          }
        />
      ) : null}

      {registration || income.length > 0
        ? table(
            "income-heading",
            "Income",
            totals.income,
            <>
              {registration ? (
                <BudgetRow
                  name="Registration"
                  label={<Link to={`${base}/registrations`}>Registration</Link>}
                  note={registration.dueText ? `${registration.dueText} still due` : null}
                  expected={registration.expectedText}
                  actual={registration.actualText}
                  open={open.has(REGISTRATION)}
                  onToggle={() => toggle(REGISTRATION)}
                  editor={
                    <AdminForm
                      intent="estimate"
                      submit="Save Estimate"
                      busy="Saving..."
                      onCancel={() => toggle(REGISTRATION)}
                      errors={errors}
                      scope={`-${REGISTRATION}`}
                      post={actionData}
                      keepScroll
                    >
                      <FormSection>
                        <MoneyField
                          id="expected-registration"
                          name="expected"
                          label="Expected"
                          defaultCents={registration.estimateCents}
                          error={errorFor(errors, `expected-${REGISTRATION}`)}
                          help="Blank uses what is billed so far. The actual amount comes from the registrations."
                        />
                      </FormSection>
                    </AdminForm>
                  }
                />
              ) : null}
              {rowsOf(income)}
            </>,
          )
        : null}
      {expenses.length > 0 || feesText
        ? table(
            "expenses-heading",
            "Expenses",
            totals.expense,
            <>
              {rowsOf(expenses)}
              {feesText ? (
                <BudgetRow
                  name="PayPal fees"
                  label={<Link to={`${base}/payments`}>PayPal fees</Link>}
                  expected={null}
                  actual={feesText}
                />
              ) : null}
            </>,
          )
        : null}
      {registration ? null : (
        <Text size="small" tone="muted">
          Registration income is not in these totals. The meeting's chairs and registration officers
          see it.
        </Text>
      )}
    </PlanningPage>
  );
}
