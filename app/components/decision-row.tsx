import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Check, Field, FieldSet } from "capsomer/react/field";
import { useState } from "react";
import { IntentForm } from "~/components/intent-form";
import { formatDate } from "capsomer/behavior/time";
import { RichTextField } from "capsomer/react/rich-text-field";
import type { createDecisions } from "~/lib/data-access/decisions";
import { notTold } from "~/lib/decision-words";
import { DATE_TIME } from "~/lib/format";
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import { reviewSummary } from "~/lib/vocab";
import { BODY_TAGS } from "~/lib/richtext";
import {
  DECISION_OUTCOME_ACTIONS,
  PRESENTATION_PREFERENCE_LABELS,
  PRESENTATION_TYPES,
  PRESENTATION_TYPE_LABELS,
  type DecisionOutcome,
} from "~/lib/vocab";
import { ConfirmForm, RowAction } from "~/components/confirm-form";
import { NativeSelect } from "capsomer/react/select-native";

export type AbstractRow = Awaited<
  ReturnType<ReturnType<typeof createDecisions>["listForEdition"]>
>[number];

export const OUTCOME_TONES = { accept: "ok", revise: "warn", reject: "muted" } as const;

const OUTCOME_OPTIONS = (["accept", "revise", "reject"] as const).map((value) => ({
  value,
  label: DECISION_OUTCOME_ACTIONS[value],
}));

/** What the table's search reads: the title as text, then the authors. */
export function searchText(abstract: AbstractRow): string {
  return [htmlToText(abstract.title), ...abstract.authorNames].join(" ");
}

export function reviewFigure(abstract: AbstractRow): string {
  const figure = reviewSummary(abstract.reviewCount, abstract.recommendationSummary);
  return abstract.averageScore === null
    ? figure
    : `${figure}. Average score ${abstract.averageScore.toFixed(1)}`;
}

/**
 * What opens under a decision's row: the form that records or changes the decision, and, once there is one, when it was
 * recorded and what the author was told, with Notify Author Again and Clear Decision.
 */
export function DecisionPanel({ abstract }: { abstract: AbstractRow }) {
  const decision = abstract.decision;
  const asked = abstract.presentationPreference;
  const [outcome, setOutcome] = useState<DecisionOutcome>(
    (decision?.outcome as DecisionOutcome) ?? "accept",
  );
  return (
    <Stack gap={4} id={`decide-${abstract.id}`}>
      <IntentForm
        intent="decide"
        fields={{ abstractId: abstract.id }}
        submit={decision ? "Update Decision" : "Save Decision"}
        size="sm"
        gap={4}
      >
        <div className="cap-grid" data-cols="2">
          <FieldSet legend="Outcome">
            <div className="cap-cluster" data-gap="4">
              {OUTCOME_OPTIONS.map((option) => (
                <Check
                  key={option.value}
                  type="radio"
                  name="outcome"
                  value={option.value}
                  label={option.label}
                  required
                  checked={outcome === option.value}
                  onChange={() => setOutcome(option.value)}
                />
              ))}
            </div>
          </FieldSet>
          {outcome === "accept" ? (
            <Field
              label="Presentation Type"
              id={`presentation-${abstract.id}`}
              help={`The author asked for: ${PRESENTATION_PREFERENCE_LABELS[asked]}.`}
            >
              <NativeSelect
                name="presentationType"
                required
                defaultValue={
                  decision?.presentationType ?? (asked === "poster" ? "poster" : "oral")
                }
                options={PRESENTATION_TYPES.map((t) => ({
                  value: t,
                  label: PRESENTATION_TYPE_LABELS[t],
                }))}
              />
            </Field>
          ) : null}
        </div>
        <RichTextField
          name="decisionMessage"
          label="Message to the Author"
          tags={BODY_TAGS}
          lines="multi"
          initialHTML={decision?.decisionMessage ?? ""}
        />
      </IntentForm>
      {decision ? (
        <div className="cap-cluster">
          <Text as="span" size="small" tone="muted">
            Recorded {formatDate(decision.decidedAt, DATE_TIME)}.
            {decision.released
              ? ` ${
                  notTold(decision)
                    ? "Author not told yet."
                    : decision.notifyState === "emailed"
                      ? "Author emailed."
                      : "Author notified in the app."
                }`
              : ""}
          </Text>
          {decision.released ? (
            <RowAction intent="notify" fields={{ abstractId: abstract.id }} variant="default">
              Notify Author Again
            </RowAction>
          ) : null}
          <ConfirmForm
            intent="clear"
            fields={{ abstractId: abstract.id }}
            variant="default"
            confirm={{
              title: "Clear this decision?",
              body: [
                decision.released
                  ? "The author already saw this decision. Clearing it hides it from them again; they are not emailed about the change. A presentation already on the program leaves it."
                  : "The abstract goes back to having no decision. Nothing has been sent to the author.",
              ],
              action: "Clear Decision",
            }}
          >
            Clear Decision
          </ConfirmForm>
        </div>
      ) : null}
    </Stack>
  );
}
