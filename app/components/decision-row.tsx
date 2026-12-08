import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Field } from "capsomer/react/field";
import { useState } from "react";
import { Form, useNavigation } from "react-router";
import { Disclosure } from "capsomer/react/disclosure";
import { Link } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import { formatDate } from "capsomer/behavior/time";
import { RichTextField } from "capsomer/react/rich-text-field";
import { confirmSubmit } from "capsomer/behavior/confirm-dialog";
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import { RichText } from "capsomer/react/trusted-html";
import type { createDecisions } from "~/lib/data-access/decisions";
import { DATE_TIME } from "~/lib/format";
import { BODY_TAGS } from "~/lib/richtext";
import {
  PRESENTATION_TYPES,
  PRESENTATION_TYPE_LABELS,
  type DecisionOutcome,
  type PresentationType,
} from "~/lib/vocab";

type AbstractRow = Awaited<
  ReturnType<ReturnType<typeof createDecisions>["listForEdition"]>
>[number];

const OUTCOME_ACTION_LABELS: Record<DecisionOutcome, string> = {
  accept: "Accept",
  revise: "Ask for changes",
  reject: "Decline",
};
const OUTCOME_TONES = { accept: "ok", revise: "warn", reject: "muted" } as const;

const OUTCOME_OPTIONS = (["accept", "revise", "reject"] as const).map((value) => ({
  value,
  label: OUTCOME_ACTION_LABELS[value],
}));

function reviewLine(abstract: AbstractRow): string {
  const { accept, revise, reject } = abstract.recommendationSummary;
  if (abstract.reviewCount === 0) return "No reviews in yet";
  const parts = [
    accept ? `${accept} accept` : "",
    revise ? `${revise} changes` : "",
    reject ? `${reject} decline` : "",
  ].filter(Boolean);
  return `${abstract.reviewCount} review${abstract.reviewCount === 1 ? "" : "s"}: ${parts.join(", ")}`;
}

export function DecisionRow({
  editionId,
  abstract,
  picked,
  onPick,
}: {
  editionId: string;
  abstract: AbstractRow;
  picked: boolean;
  onPick: () => void;
}) {
  const navigation = useNavigation();
  const busy = navigation.state === "submitting";
  const decision = abstract.decision;
  const [outcome, setOutcome] = useState<DecisionOutcome>(
    (decision?.outcome as DecisionOutcome) ?? "accept",
  );
  const type = decision?.presentationType
    ? (PRESENTATION_TYPE_LABELS[decision.presentationType as PresentationType] ??
      decision.presentationType)
    : null;

  // A withdrawn abstract is no longer decided; a chair's own abstract is decided by another chair or an admin.
  const withdrawn = abstract.status === "withdrawn";
  const locked = withdrawn || abstract.own;

  return (
    <li className="row-pad">
      <div className="pick-row">
        {decision || locked ? (
          <span aria-hidden="true" className="pick-spacer" />
        ) : (
          <label className="cap-check">
            <input
              type="checkbox"
              name="abstractId"
              value={abstract.id}
              form="bulk-decide"
              checked={picked}
              onChange={onPick}
            />
            <span className="cap-sr-only">Tick {htmlToText(abstract.title)}</span>
          </label>
        )}
        <Stack gap={1}>
          <strong>
            <RichText
              as="span"
              html={abstract.title}
              fallback={<span className="cap-muted">Untitled</span>}
            />
          </strong>
          <Text as="span" size="small" tone="muted">
            {abstract.authorNames.length > 0
              ? abstract.authorNames.join(", ")
              : "No authors listed"}
          </Text>
          <Text as="span" size="small" tone="muted">
            {reviewLine(abstract)}
            {abstract.reviewCount > 0 ? (
              <>
                {" \u00b7 "}
                <Link to={`/admin/editions/${editionId}/review/${abstract.id}`}>Read reviews</Link>
              </>
            ) : null}
          </Text>
        </Stack>
        <div className="pick-more cap-cluster">
          {decision ? (
            <>
              <Pill tone={OUTCOME_TONES[decision.outcome as DecisionOutcome] ?? "muted"}>
                {OUTCOME_ACTION_LABELS[decision.outcome as DecisionOutcome] ?? decision.outcome}
                {type ? `, ${type.toLowerCase()}` : ""}
              </Pill>
              <Pill tone={decision.released ? "ok" : "warn"}>
                {decision.released ? "Released" : "Not released"}
              </Pill>
              {decision.released ? (
                <Text as="span" size="small" tone="muted">
                  {decision.notifyState === "emailed"
                    ? "Author emailed"
                    : decision.notifyState === "in_app"
                      ? "Author notified in the app"
                      : "Author not told yet"}
                </Text>
              ) : null}
            </>
          ) : (
            <Pill tone="muted">{withdrawn ? "Withdrawn" : "No decision"}</Pill>
          )}
          {abstract.own ? <Pill tone="warn">Your own abstract</Pill> : null}
          {locked ? null : (
            <Disclosure
              summary={decision ? "Change decision" : "Decide"}
              size="sm"
              marker="triangle"
            >
              <Stack gap={4}>
                <Form method="post">
                  <Stack gap={4}>
                    <input type="hidden" name="intent" value="decide" />
                    <input type="hidden" name="abstractId" value={abstract.id} />
                    <div className="cap-grid" data-cols="2">
                      <Stack as="fieldset" gap={2}>
                        <legend className="cap-field-label">Outcome</legend>
                        <div className="cap-cluster">
                          {OUTCOME_OPTIONS.map((option) => (
                            <label key={option.value} className="cap-check">
                              <input
                                type="radio"
                                name="outcome"
                                value={option.value}
                                required
                                checked={outcome === option.value}
                                onChange={() => setOutcome(option.value)}
                              />
                              {option.label}
                            </label>
                          ))}
                        </div>
                      </Stack>
                      {outcome === "accept" ? (
                        <Field label="Presentation type" id={`presentation-${abstract.id}`}>
                          <select
                            name="presentationType"
                            required
                            defaultValue={decision?.presentationType ?? "oral"}
                            className="cap-select"
                          >
                            {PRESENTATION_TYPES.map((t) => (
                              <option key={t} value={t}>
                                {PRESENTATION_TYPE_LABELS[t]}
                              </option>
                            ))}
                          </select>
                        </Field>
                      ) : null}
                    </div>
                    <RichTextField
                      name="decisionMessage"
                      label="Message to the author"
                      tags={BODY_TAGS}
                      lines="multi"
                      initialHTML={decision?.decisionMessage ?? ""}
                    />
                    <div className="cap-cluster">
                      <button
                        type="submit"
                        disabled={busy}
                        className="cap-btn"
                        data-variant="primary"
                        data-size="sm"
                      >
                        {decision ? "Update decision" : "Save decision"}
                      </button>
                    </div>
                  </Stack>
                </Form>
                {decision ? (
                  <div className="cap-cluster">
                    <Text as="span" size="small" tone="muted">
                      Recorded {formatDate(decision.decidedAt, DATE_TIME)}.
                    </Text>
                    {decision.released ? (
                      <Form method="post">
                        <input type="hidden" name="intent" value="notify" />
                        <input type="hidden" name="abstractId" value={abstract.id} />
                        <button type="submit" disabled={busy} className="cap-btn" data-size="sm">
                          Notify author again
                        </button>
                      </Form>
                    ) : null}
                    <Form method="post">
                      <input type="hidden" name="intent" value="clear" />
                      <input type="hidden" name="abstractId" value={abstract.id} />
                      <button
                        type="submit"
                        disabled={busy}
                        onClick={(e) =>
                          confirmSubmit(e, {
                            title: "Clear this decision?",
                            action: "Clear decision",
                          })
                        }
                        className="cap-btn"
                        data-variant="link"
                        data-size="sm"
                      >
                        Clear decision
                      </button>
                    </Form>
                  </div>
                ) : null}
              </Stack>
            </Disclosure>
          )}
        </div>
      </div>
    </li>
  );
}
