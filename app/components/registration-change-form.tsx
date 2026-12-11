import "capsomer/plan-choice.css";
import { PlanChoice } from "capsomer/react/price-card";
import { TextField } from "capsomer/react/field";
import { Text } from "capsomer/react/text";
import { formatMoney, moneyInputValue } from "@dustinedwards/site-runtime/money";
import { AddonList } from "~/components/addon-list";
import { AdminForm } from "~/components/admin-form";
import { FieldPair, FormSection } from "~/components/form-layout";
import { errorFor, type FieldError as FieldErrorData } from "~/lib/field-errors";
import { formatDate } from "capsomer/behavior/time";
import { DATE_MEDIUM, formatDeadline } from "~/lib/format";
import type { ChangeQuote } from "~/lib/data-access/registration-change-types";
import { ADJUST_NOTE_MAX, ATTENDEE_LIMITS } from "~/lib/vocab";

export interface ChangeFee {
  id: string;
  kind: "attendance" | "addon";
  label: string;
  description: string | null;
  currency: string;
  priceCents: number;
  full: boolean;
}

export interface ChangeRegistration {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  categoryId: string;
  categoryLabel: string;
  currency: string;
  totalCents: number;
  items: Array<{ categoryId: string; quantity: number }>;
}

export interface ChangeRecord {
  id: string;
  kind: "adjustment" | "transfer" | "refund" | (string & {});
  actorRole: "registrant" | "organizer" | null;
  fromText: string | null;
  toText: string | null;
  amountCents: number;
  fromTotalCents: number | null;
  toTotalCents: number | null;
  note?: string | null;
  createdAt: Date;
}

/** What a change does to the money, in the words the page and the confirmation use. */
function quoteLines(quote: ChangeQuote): string[] {
  const money = (cents: number) => formatMoney(cents, quote.currency);
  const lines = [
    `Total: ${money(quote.fromTotalCents)} now, ${money(quote.toTotalCents)} after the change.`,
  ];
  if (quote.balanceCents > 0 && quote.paidCents > 0) {
    lines.push(
      `You have paid ${money(quote.paidCents)}. Balance due: ${money(quote.balanceCents)}, only the difference.`,
    );
  } else if (quote.balanceCents > 0) {
    lines.push(`Nothing is paid yet. Amount due: ${money(quote.balanceCents)}.`);
  }
  if (quote.refundDueCents > 0) {
    lines.push(`${money(quote.refundDueCents)} will be refunded. An organizer sends the refund.`);
  }
  if (quote.keptCents > 0) {
    lines.push(
      `Registration fees are not refunded after ${formatDeadline(quote.noRefundAfter as Date)}, so nothing is refunded. The ${money(quote.keptCents)} already paid is kept.`,
    );
  }
  if (quote.balanceCents === 0 && quote.refundDueCents === 0 && quote.keptCents === 0) {
    lines.push("Nothing more is owed and nothing is refunded.");
  }
  return lines;
}

/** The change form: a new type and add-ons, a review of what it does to the money, and handing the registration to another person. */
export function RegistrationChangeForm({
  registration,
  fees,
  review,
  errors,
  typed,
  history,
  backTo,
  controlPasses,
  canAdjust,
}: {
  registration: ChangeRegistration;
  fees: ChangeFee[];
  review: {
    quote: ChangeQuote;
    input: { categoryId: string; addons?: Record<string, number> };
  } | null;
  errors: FieldErrorData[];
  typed: {
    firstName?: string;
    lastName?: string;
    email?: string;
    institution?: string | null;
  } | null;
  history: ChangeRecord[];
  backTo: string;
  /** Handing it over passes control of it to the new person. */
  controlPasses: boolean;
  /** An organizer of the meeting may also correct the total itself. */
  canAdjust: boolean;
}) {
  const error = (id: string) => errorFor(errors, id);
  const types = fees.filter((fee) => fee.kind === "attendance");
  const addons = fees.filter((fee) => fee.kind === "addon");
  const chosen = review?.input ?? {
    categoryId: registration.categoryId,
    addons: Object.fromEntries(registration.items.map((i) => [i.categoryId, i.quantity])),
  };
  const money = (cents: number, currency = registration.currency) => formatMoney(cents, currency);
  const name = `${registration.firstName} ${registration.lastName}`;
  return (
    <div className="form-page cap-stack" data-gap="8">
      {/* The page's main action is the change of type: Review Change, then Confirm Change. Handing over and adjusting the total are
          other things an organizer or registrant may do, so their buttons are plain. */}
      <AdminForm
        intent="review"
        submit="Review Change"
        quiet={review !== null}
        cancelTo={backTo}
        key={review ? "review" : "edit"}
      >
        <FormSection
          title="Type and Add-Ons"
          id="type"
          help={`Now: ${registration.categoryLabel}, ${money(registration.totalCents)}. Only the difference in money is paid or refunded.`}
        >
          <PlanChoice
            required
            id="categoryId"
            name="categoryId"
            legend="Registration Type (Required)"
            error={error("categoryId")}
            className="fee-list"
            defaultValue={chosen.categoryId}
            options={types.map((fee) => ({
              value: fee.id,
              name: fee.label,
              price: fee.full ? "Full" : money(fee.priceCents, fee.currency),
              disabled: fee.full,
              note:
                [fee.full ? "No places are left for this type." : null, fee.description]
                  .filter(Boolean)
                  .join(" ") || undefined,
            }))}
          />
          <AddonList addons={addons} quantities={chosen.addons} error={error} />
        </FormSection>
      </AdminForm>

      {review ? (
        <AdminForm
          intent="confirm"
          submit="Confirm Change"
          busy="Changing..."
          fields={{
            categoryId: review.input.categoryId,
            reviewedTotal: String(review.quote.toTotalCents),
            ...Object.fromEntries(
              Object.entries(review.input.addons ?? {}).map(([id, quantity]) => [
                `addon:${id}`,
                String(quantity),
              ]),
            ),
          }}
        >
          <FormSection title="Confirm the Change" id="confirm">
            <Text>
              From {review.quote.fromText} to {review.quote.toText}.
            </Text>
            <ul className="plain-lines" aria-label="What the Change Does to the Money">
              {quoteLines(review.quote).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </FormSection>
        </AdminForm>
      ) : null}

      <AdminForm intent="handover" submit="Hand Over Registration" quiet>
        <FormSection
          title="Hand to Another Person"
          id="handover"
          help={`${name} is replaced by someone else. Their badge name, diet, access needs and emergency contact are cleared, and photo permission starts off. No money moves. ${
            controlPasses
              ? "The new person takes control of this registration: once signed in with their email they can change it, cancel it and pay for it. You will no longer see its answers or ticket, and you keep the receipt for what you paid."
              : "You keep control of this registration and its payment. The new person sees it once their email is confirmed on the site."
          }`}
        >
          <FieldPair>
            <TextField
              id="firstName"
              error={error("firstName")}
              name="firstName"
              label="First Name"
              required
              autoComplete="off"
              maxLength={ATTENDEE_LIMITS.firstName}
              defaultValue={typed?.firstName ?? ""}
            />
            <TextField
              id="lastName"
              error={error("lastName")}
              name="lastName"
              label="Last Name"
              required
              autoComplete="off"
              maxLength={ATTENDEE_LIMITS.lastName}
              defaultValue={typed?.lastName ?? ""}
            />
          </FieldPair>
          <TextField
            id="email"
            error={error("email")}
            name="email"
            label="Email"
            type="email"
            required
            autoComplete="off"
            maxLength={ATTENDEE_LIMITS.email}
            defaultValue={typed?.email ?? ""}
          />
          <TextField
            id="institution"
            name="institution"
            label="Institution"
            autoComplete="off"
            maxLength={ATTENDEE_LIMITS.institution}
            defaultValue={typed?.institution ?? ""}
          />
        </FormSection>
      </AdminForm>

      {canAdjust ? (
        <AdminForm intent="adjust" submit="Adjust Total" quiet>
          <FormSection
            title="Adjust Total"
            id="adjust"
            help="Set the total when it is wrong for a reason the type and add-ons do not show. Money already paid stays paid: a higher total leaves a balance due, a lower one is owed back. The change and your note are kept in the history."
          >
            <TextField
              id="total"
              name="total"
              label="New Total"
              required
              inputMode="decimal"
              autoComplete="off"
              defaultValue={moneyInputValue(registration.totalCents, registration.currency)}
            />
            <TextField
              id="note"
              name="note"
              label="Reason"
              required
              autoComplete="off"
              maxLength={ADJUST_NOTE_MAX}
            />
          </FormSection>
        </AdminForm>
      ) : null}

      {history.length > 0 ? (
        <FormSection title="Earlier Changes" id="history">
          <ul className="divided">
            {history.map((change) => (
              <li key={change.id} className="row-pad">
                <Text size="small">
                  {formatDate(change.createdAt, { ...DATE_MEDIUM })}, by{" "}
                  {change.actorRole === "organizer" ? "an organizer" : "the registrant"}:{" "}
                  {change.kind === "refund"
                    ? `refund of ${money(change.amountCents)} recorded`
                    : change.kind === "waiver"
                      ? `${money(Math.abs(change.amountCents))} of the price forgiven, because that refund was not owed back`
                      : `${change.fromText ?? ""} to ${change.toText ?? ""}`}
                  {change.kind === "adjustment" &&
                  change.fromTotalCents !== null &&
                  change.toTotalCents !== null
                    ? ` (${money(change.fromTotalCents)} to ${money(change.toTotalCents)})`
                    : ""}
                  .
                  {canAdjust && change.kind === "adjustment" && change.note
                    ? ` Reason: ${change.note}.`
                    : ""}
                </Text>
              </li>
            ))}
          </ul>
        </FormSection>
      ) : null}
    </div>
  );
}
