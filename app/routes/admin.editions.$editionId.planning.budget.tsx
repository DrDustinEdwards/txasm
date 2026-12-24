import type { ReactNode } from "react";
import { useActionData } from "react-router";
import { env } from "cloudflare:workers";
import { Empty } from "capsomer/react/empty";
import { MoneyField, TextField } from "capsomer/react/field";
import { ButtonLink, Link } from "capsomer/react/link";
import { Table } from "capsomer/react/table";
import { Text } from "capsomer/react/text";
import "capsomer/table.css";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import type { Route } from "./+types/admin.editions.$editionId.planning.budget";
import { AdminForm } from "~/components/admin-form";
import {
  AddPanel,
  FieldPair,
  FormSection,
  PanelButton,
  useAddPanel,
  useEditPanels,
} from "~/components/form-layout";
import { IntentForm } from "~/components/intent-form";
import { LineFields, SectionNames } from "~/components/plan-fields";
import { PlanEditor, PlanningPage, PlanSection } from "~/components/planning-page";
import { EditToggle } from "~/components/row-edit";
import { requireMeetingRead } from "~/lib/auth.server";
import { getDataAccess, runsRegistrations } from "~/lib/data-access";
import { errorFor, fieldErrorsOf } from "~/lib/field-errors";
import { runAdminIntent } from "~/lib/form.server";
import { budgetFigures } from "~/lib/planning-budget.server";
import { planForm, planMeeting, readLine, readPricing } from "~/lib/planning-form.server";
import { pageTitle } from "~/lib/site-meta";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Planning Budget"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor } = await requireMeetingRead(request, params.editionId);
  const da = getDataAccess(env);
  const sees = runsRegistrations(actor, params.editionId);
  const [edition, { lines, pricing }, registrations, payments] = await Promise.all([
    planMeeting(actor, params.editionId),
    da.planning.budget(actor, params.editionId),
    sees ? da.registrations.listForEdition(actor, params.editionId) : null,
    sees ? da.paymentList.list(actor, params.editionId) : null,
  ]);
  return {
    edition,
    now: Date.now(),
    ...budgetFigures(lines, pricing, registrations, payments),
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const { editionId } = params;
  const { actor, planning, form, id, suffix, intent, back } = await planForm(request, editionId);
  return runAdminIntent(intent, back, {
    "save-line": () => planning.saveLine(actor, editionId, id, readLine(form, suffix)),
    "remove-line": () => planning.removeLine(actor, editionId, id ?? ""),
    load: () => planning.loadLines(actor, editionId),
    "save-pricing": () => planning.savePricing(actor, editionId, readPricing(form)),
  });
}

type Group = Route.ComponentProps["loaderData"]["income"][number];
const NONE = "–";

/** A budget table's row: what it is for, the two amounts, its Edit button, and its form on a row of its own below. */
function BudgetRow({
  name,
  label,
  notes = [],
  expected,
  actual,
  open,
  onToggle,
  editor,
}: {
  name: string;
  label: ReactNode;
  notes?: readonly (string | null)[];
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
          {notes.map((note) =>
            note ? (
              <span key={note} className="plan-note">
                {note}
              </span>
            ) : null,
          )}
        </th>
        <td data-num>{expected ?? NONE}</td>
        <td data-num>{actual ?? NONE}</td>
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

/** A table of the budget: a name, the expected amount, the actual one, and where its rows can be changed, an Edit column. */
function BudgetTable({
  title,
  first,
  sums = false,
  children,
}: {
  title: string;
  /** The heading of the first column. */
  first: string;
  sums?: boolean;
  children: ReactNode;
}) {
  return (
    <Table
      caption={title}
      captionHidden
      tableClassName={sums ? "plan-budget plan-sums" : "plan-budget"}
    >
      <thead>
        <tr>
          <th scope="col">{first}</th>
          <th scope="col" data-num>
            Expected
          </th>
          <th scope="col" data-num>
            Actual
          </th>
          {sums ? null : (
            <th scope="col">
              <span className="cap-sr-only">Edit</span>
            </th>
          )}
        </tr>
      </thead>
      {children}
    </Table>
  );
}

function SumRow({
  label,
  expected,
  actual,
}: {
  label: string;
  expected: string;
  actual: string | null;
}) {
  return (
    <tr>
      <th scope="row">{label}</th>
      <td data-num>{expected}</td>
      <td data-num>{actual ?? NONE}</td>
      <td />
    </tr>
  );
}

export default function PlanningBudget({ loaderData }: Route.ComponentProps) {
  const { edition, now, empty, income, expenses, registration, registered, feesText } = loaderData;
  const { pricing, pricedFor, tax, totals } = loaderData;
  const actionData = useActionData<typeof action>();
  const { open, toggle } = useEditPanels(actionData);
  const add = useAddPanel(actionData);
  const pricingPanel = useAddPanel(actionData);
  const errors = fieldErrorsOf(actionData);
  const base = `/admin/editions/${edition.id}`;

  // The lines with no heading come first, after `lead` (what the site's own records add), then each heading's.
  const bodies = (groups: Group[], lead: ReactNode) => {
    const plain = groups.find((group) => group.section === null);
    const rows = (group: Group | undefined) =>
      group?.lines.map((line) => (
        <BudgetRow
          key={line.id}
          name={line.label}
          label={line.label}
          notes={[line.timesText, line.note]}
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
    return (
      <>
        {lead || plain ? (
          <tbody>
            {lead}
            {rows(plain)}
          </tbody>
        ) : null}
        {groups.map((group) =>
          group.section === null ? null : (
            <tbody key={group.section}>
              <tr>
                <th scope="rowgroup">{group.section}</th>
                <td data-num>{group.expected}</td>
                <td data-num>{group.actual}</td>
                <td />
              </tr>
              {rows(group)}
            </tbody>
          ),
        )}
      </>
    );
  };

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
      <SectionNames names={loaderData.sections} />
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

      <PlanSection
        id="summary-heading"
        title="Summary"
        aside={<PanelButton panel={pricingPanel}>Edit Pricing</PanelButton>}
      >
        {pricedFor.length > 0 ? <Text tone="muted">{pricedFor.join(", ")}</Text> : null}
        <AddPanel open={pricingPanel.open} title="Pricing" id="pricing">
          <AdminForm
            intent="save-pricing"
            submit="Save Pricing"
            busy="Saving..."
            onCancel={pricingPanel.hide}
            errors={errors}
            post={actionData}
          >
            <FormSection>
              <FieldPair>
                <TextField
                  id="people"
                  label="People"
                  name="people"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  defaultValue={pricing.people ?? ""}
                  help={registered === null ? undefined : `${registered} registered so far.`}
                />
                <MoneyField
                  id="registration"
                  name="registration"
                  label="Registration Price"
                  defaultCents={pricing.registrationCents}
                  error={errorFor(errors, "registration")}
                />
              </FieldPair>
              <TextField
                id="tax"
                label="Tax Percent"
                name="tax"
                inputMode="decimal"
                defaultValue={pricing.taxBps === null ? "" : pricing.taxBps / 100}
                help="Added to the expenses marked as taxed."
              />
            </FormSection>
          </AdminForm>
        </AddPanel>
        <BudgetTable title="Summary" first="Figure" sums>
          <tbody>
            {loaderData.summary.map(([label, expected, actual]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td data-num>{expected ?? NONE}</td>
                <td data-num>{actual ?? NONE}</td>
              </tr>
            ))}
          </tbody>
        </BudgetTable>
        {registered === null ? (
          <Text size="small" tone="muted">
            Registration payments are not shown here. The meeting's chairs and registration officers
            see them.
          </Text>
        ) : null}
      </PlanSection>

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

      <PlanSection id="income-heading" title="Income">
        <BudgetTable title="Income" first="Line">
          {bodies(
            income,
            <BudgetRow
              name="Registration"
              label={
                registered === null ? (
                  "Registration"
                ) : (
                  <Link to={`${base}/registrations`}>Registration</Link>
                )
              }
              notes={registration.notes}
              expected={registration.expectedText}
              actual={registration.actualText}
            />,
          )}
          <tfoot>
            <SumRow label="Total" {...totals.income} />
          </tfoot>
        </BudgetTable>
      </PlanSection>

      {expenses.length > 0 || feesText ? (
        <PlanSection id="expenses-heading" title="Expenses">
          <BudgetTable title="Expenses" first="Line">
            {bodies(
              expenses,
              feesText ? (
                <BudgetRow
                  name="PayPal fees"
                  label={<Link to={`${base}/payments`}>PayPal fees</Link>}
                  expected={null}
                  actual={feesText}
                />
              ) : null,
            )}
            <tfoot>
              {tax ? (
                <>
                  <SumRow label="Subtotal" expected={tax.subtotal} actual={null} />
                  <SumRow label={`Tax (${tax.rate})`} expected={tax.amount} actual={null} />
                </>
              ) : null}
              <SumRow label="Total" {...totals.expense} />
            </tfoot>
          </BudgetTable>
        </PlanSection>
      ) : null}
    </PlanningPage>
  );
}
