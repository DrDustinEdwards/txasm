import { Form, useNavigation } from "react-router";
import "capsomer/plan-choice.css";
import { PlanChoice } from "capsomer/react/price-card";
import { TextField } from "capsomer/react/field";
import { Panel } from "capsomer/react/panel";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { formatMoney, moneyInputValue } from "@dustinedwards/site-runtime/money";
import { ButtonLink } from "capsomer/react/link";
import { AddonList } from "~/components/addon-list";
import { IntentForm } from "~/components/intent-form";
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
  const submitting = useNavigation().state === "submitting";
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
    <Stack gap={6}>
      <Panel title="Type and Add-Ons">
        <Stack as={Form} method="post" noValidate gap={6} key={review ? "review" : "edit"}>
          <input type="hidden" name="intent" value="review" />
          <Text>
            Now: {registration.categoryLabel}, {money(registration.totalCents)}. Only the difference
            in money is paid or refunded.
          </Text>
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
          <div>
            <button type="submit" disabled={submitting} className="cap-btn">
              Review Change
            </button>
          </div>
        </Stack>
      </Panel>

      {review ? (
        <Panel title="Confirm the Change">
          <Stack gap={4}>
            <Text>
              From {review.quote.fromText} to {review.quote.toText}.
            </Text>
            <ul className="plain-lines" aria-label="What the Change Does to the Money">
              {quoteLines(review.quote).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <Form method="post" className="cap-cluster">
              <input type="hidden" name="intent" value="confirm" />
              <input type="hidden" name="categoryId" value={review.input.categoryId} />
              <input type="hidden" name="reviewedTotal" value={review.quote.toTotalCents} />
              {Object.entries(review.input.addons ?? {}).map(([id, quantity]) => (
                <input key={id} type="hidden" name={`addon:${id}`} value={quantity} />
              ))}
              <button
                type="submit"
                disabled={submitting}
                className="cap-btn"
                data-variant="primary"
              >
                {submitting ? "Changing..." : "Confirm Change"}
              </button>
            </Form>
          </Stack>
        </Panel>
      ) : null}

      <Panel title="Hand to Another Person">
        <IntentForm intent="handover" submit="Hand Over Registration" gap={4}>
          <Text>
            {name} is replaced by someone else. Their badge name, diet, access needs and emergency
            contact are cleared, and photo permission starts off. No money moves.{" "}
            {controlPasses
              ? "The new person takes control of this registration: once signed in with their email they can change it, cancel it and pay for it. You will no longer see its answers or ticket, and you keep the receipt for what you paid."
              : "You keep control of this registration and its payment. The new person sees it once their email is confirmed on the site."}
          </Text>
          <div className="cap-grid" data-cols="2">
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
          </div>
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
        </IntentForm>
      </Panel>

      {canAdjust ? (
        <Panel title="Adjust Total">
          <IntentForm intent="adjust" submit="Adjust Total" gap={4}>
            <Text>
              Set the total when it is wrong for a reason the type and add-ons do not show. Money
              already paid stays paid: a higher total leaves a balance due, a lower one is owed
              back. The change and your note are kept in the history.
            </Text>
            <TextField
              id="total"
              name="total"
              label="New total"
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
          </IntentForm>
        </Panel>
      ) : null}

      {history.length > 0 ? (
        <Panel title="Earlier Changes">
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
        </Panel>
      ) : null}

      <div>
        <ButtonLink to={backTo}>Back</ButtonLink>
      </div>
    </Stack>
  );
}
