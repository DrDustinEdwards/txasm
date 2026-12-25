import { Field } from "capsomer/react/field";
import { Banner } from "capsomer/react/banner";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { Disclosure } from "capsomer/react/disclosure";
import "capsomer/disclosure.css";
import { Form, redirect, useActionData } from "react-router";
import { ConfirmForm } from "~/components/confirm-form";
import { plainTitle } from "~/lib/a11y-names";
import type { Route } from "./+types/judging.$assignmentId";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { refuse, requireActor } from "~/lib/auth.server";
import {
  ConflictOfInterestError,
  DeadlinePassedError,
  FieldErrors,
  ValidationError,
  getDataAccess,
} from "~/lib/data-access";
import { FORM_LIMIT } from "~/lib/form.server";
import { FormErrors } from "~/components/form-errors";
import { errorFor, fieldErrorsOf } from "~/lib/field-errors";
import { postedScores, RUBRIC_SECTION_LABELS, RUBRICS } from "~/lib/rubrics";
import { JudgingEntryLines } from "~/components/judging-entry";
import { MemberHead } from "~/components/member-parts";
import { ScoreItem } from "~/components/score-item";
import "~/styles/member.css";
import "capsomer/segmented.css";

// Hydrated so declaring a conflict asks first: the presentation leaves the judge's list.
export const handle = { hydrate: true };

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Score a Presentation"));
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
    const scores = postedScores(form);
    // Read before the save, which marks this sheet scored: the next one still waiting.
    const { nextAssignmentId } = await judgeScores.scoreSheet(actor, assignmentId);
    await judgeScores.save(actor, {
      assignmentId,
      scores,
      comment: String(form.get("comment") ?? ""),
    });
    return redirect(nextAssignmentId ? `/judging/${nextAssignmentId}` : "/judging?saved=1");
  } catch (error) {
    if (error instanceof FieldErrors) return { fieldErrors: error.fields };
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
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const errors = fieldErrorsOf(actionData);
  const { format } = sheet.entry;
  const rubric = format ? RUBRICS[format] : null;

  return (
    // Keyed by sheet, so "save and next" starts the next presentation with a fresh form.
    <div className="member-page" key={sheet.assignmentId}>
      <MemberHead
        crumbs={[
          { label: "My Judging", href: "/judging" },
          { label: plainTitle(sheet.entry.title, "Untitled") },
        ]}
        title="Score a Presentation"
        facts={
          <span>
            {sheet.position} of {sheet.total}
          </span>
        }
      >
        <JudgingEntryLines entry={sheet.entry} />
      </MemberHead>

      <FormErrors errors={errors} post={actionData} />
      <FormStatus status={status} />
      {sheet.closed ? (
        <Banner tone="warn">Judging is closed. Your scores can no longer change.</Banner>
      ) : null}
      {!rubric || !format ? (
        <Banner tone="info">
          This presentation is not yet set as oral or poster, so it has no score sheet. Tell a
          chair.
        </Banner>
      ) : sheet.criteria.length === 0 ? (
        <Banner tone="info">The rubric is not ready yet. Check back soon.</Banner>
      ) : (
        <Stack as={Form} method="post" noValidate gap={6}>
          <Text size="small" tone="muted">
            {rubric.instructions}
          </Text>
          {rubric.sections.map((section) => {
            const items = sheet.criteria.filter((item) => item.section === section);
            return items.length === 0 ? null : (
              <Stack as="section" gap={5} key={section}>
                <Title as="h2" size={5}>
                  {RUBRIC_SECTION_LABELS[section]}
                </Title>
                {items.map((item) => (
                  <ScoreItem
                    key={item.id}
                    rubric={format}
                    item={item}
                    number={sheet.criteria.indexOf(item) + 1}
                    value={sheet.scores[item.id]}
                    disabled={sheet.closed}
                    error={errorFor(errors, `score-${item.id}`)}
                  />
                ))}
              </Stack>
            );
          })}

          <Field label="Comments" help="Optional. Only the chairs read this.">
            <textarea
              id="comment"
              name="comment"
              rows={3}
              defaultValue={sheet.comment}
              disabled={sheet.closed}
              className="cap-input"
            />
          </Field>

          {sheet.closed ? null : (
            <div>
              <button type="submit" className="cap-btn" data-variant="primary" data-size="lg">
                {sheet.nextAssignmentId ? "Save and Next" : "Save"}
              </button>
            </div>
          )}
        </Stack>
      )}

      {sheet.closed || sheet.scored ? null : (
        <Disclosure summary="I should not judge this presentation" variant="card">
          <ConfirmForm
            intent="conflict"
            fields={{}}
            variant="danger"
            confirm={{
              title: "Declare a conflict and leave this presentation?",
              action: "Declare Conflict",
            }}
            controls={
              <>
                <Text size="small" tone="muted">
                  The presentation leaves your list and the chairs are told.
                </Text>
                <Field label="Reason, if you want to give one">
                  <textarea id="note" name="note" rows={2} className="cap-input" />
                </Field>
              </>
            }
          >
            I Have a Conflict
          </ConfirmForm>
        </Disclosure>
      )}
    </div>
  );
}
