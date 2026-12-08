import { Banner } from "capsomer/react/banner";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Link } from "capsomer/react/link";
import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import type { Route } from "./+types/judging.$assignmentId";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { refuse, requireActor } from "~/lib/auth.server";
import {
  ConflictOfInterestError,
  DeadlinePassedError,
  ValidationError,
  getDataAccess,
} from "~/lib/data-access";
import { FORM_LIMIT } from "~/lib/form.server";
import {
  JUDGING_SCORE_LABELS,
  JUDGING_SCORES,
  JUDGING_SECTION_LABELS,
  JUDGING_SECTIONS,
} from "~/lib/vocab";
import { JudgingEntryLines } from "~/components/judging-entry";
import "capsomer/segmented.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Score a presentation"));
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireActor(request);
  const { judgeScores } = getDataAccess(context.get(cloudflareContext).env);
  try {
    return await judgeScores.scoreSheet(actor, params.assignmentId);
  } catch (error) {
    refuse(error, request, "judge assignment");
  }
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireActor(request);
  const { judgeScores } = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const assignmentId = params.assignmentId;
  try {
    if (form.get("intent") === "conflict") {
      await judgeScores.declareConflict(actor, {
        assignmentId,
        note: String(form.get("note") ?? ""),
      });
      return redirect("/judging");
    }
    const scores: Record<string, number> = {};
    for (const [name, value] of form) {
      if (name.startsWith("score-")) scores[name.slice("score-".length)] = Number(value);
    }
    // Read before the save, which marks this sheet scored: the next one still waiting.
    const { nextAssignmentId } = await judgeScores.scoreSheet(actor, assignmentId);
    await judgeScores.save(actor, {
      assignmentId,
      scores,
      comment: String(form.get("comment") ?? ""),
    });
    return redirect(nextAssignmentId ? `/judging/${nextAssignmentId}` : "/judging");
  } catch (error) {
    if (
      error instanceof ValidationError ||
      error instanceof DeadlinePassedError ||
      error instanceof ConflictOfInterestError
    ) {
      return { error: error.message };
    }
    refuse(error, request, "judge assignment");
  }
}

export default function JudgingScoreSheet({ loaderData }: Route.ComponentProps) {
  const sheet = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const submitting = useNavigation().state === "submitting";

  return (
    // Keyed by sheet, so "save and next" starts the next presentation with a fresh form.
    <div className="cap-column cap-stack" data-gap="6" key={sheet.assignmentId}>
      <Stack gap={2}>
        <Text size="small" tone="muted">
          <Link to="/judging">All my presentations</Link> · {sheet.position} of {sheet.total}
        </Text>
        <Title as="h1" size={3}>
          Score this presentation
        </Title>
        <JudgingEntryLines entry={sheet.entry} />
      </Stack>

      <FormStatus status={status} />
      {sheet.closed ? (
        <Banner tone="warn">Judging is closed. Your scores can no longer change.</Banner>
      ) : null}
      {sheet.criteria.length === 0 ? (
        <Banner tone="info">The rubric is not ready yet. Check back soon.</Banner>
      ) : (
        <Stack as={Form} method="post" gap={6}>
          <Text size="small" tone="muted">
            Score each item from 1 ({JUDGING_SCORE_LABELS[0].toLowerCase()}) to 5 (
            {JUDGING_SCORE_LABELS[4].toLowerCase()}).
          </Text>
          {JUDGING_SECTIONS.map((section) => (
            <Stack as="section" gap={4} key={section}>
              <h2 className="subsection-title">{JUDGING_SECTION_LABELS[section]}</h2>
              {sheet.criteria
                .filter((criterion) => criterion.section === section)
                .map((criterion) => (
                  <fieldset
                    key={criterion.id}
                    className="cap-seg"
                    disabled={sheet.closed}
                    aria-describedby={criterion.description ? `about-${criterion.id}` : undefined}
                  >
                    <legend>{criterion.label}</legend>
                    {criterion.description ? (
                      <Text id={`about-${criterion.id}`} size="small" tone="muted">
                        {criterion.description}
                      </Text>
                    ) : null}
                    <div className="cap-seg-options" data-size="lg" data-fill="">
                      {JUDGING_SCORES.map((score) => (
                        <label key={score}>
                          <input
                            type="radio"
                            name={`score-${criterion.id}`}
                            value={score}
                            required
                            defaultChecked={sheet.scores[criterion.id] === score}
                          />{" "}
                          {score}
                          <span className="cap-sr-only">, {JUDGING_SCORE_LABELS[score - 1]}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ))}
            </Stack>
          ))}

          <Stack gap={2}>
            <label htmlFor="comment" className="cap-field-label">
              Comment
            </label>
            <textarea
              id="comment"
              name="comment"
              rows={3}
              defaultValue={sheet.comment}
              disabled={sheet.closed}
              aria-describedby="comment-help"
              className="cap-input"
            />
            <Text id="comment-help" size="small" tone="muted">
              If you like. Only the chairs read this.
            </Text>
          </Stack>

          {sheet.closed ? null : (
            <button
              type="submit"
              disabled={submitting}
              className="cap-btn"
              data-variant="primary"
              data-size="lg"
            >
              {sheet.nextAssignmentId ? "Save and next" : "Save"}
            </button>
          )}
        </Stack>
      )}

      {sheet.closed ? null : (
        <details>
          <summary>I should not judge this presentation</summary>
          <Stack as={Form} method="post" gap={3}>
            <Text size="small" tone="muted">
              Say so if you know the presenter well, worked on this project, or cannot be fair for
              any reason. The presentation leaves your list and the chairs are told.
            </Text>
            <Stack gap={2}>
              <label htmlFor="note" className="cap-field-label">
                Reason, if you want to give one
              </label>
              <textarea id="note" name="note" rows={2} className="cap-input" />
            </Stack>
            <button
              type="submit"
              name="intent"
              value="conflict"
              disabled={submitting}
              className="cap-btn"
              data-variant="danger"
            >
              I have a conflict
            </button>
          </Stack>
        </details>
      )}
    </div>
  );
}
