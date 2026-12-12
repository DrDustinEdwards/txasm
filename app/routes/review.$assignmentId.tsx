import { Check, Field, FieldSet } from "capsomer/react/field";
import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import { NativeSelect } from "capsomer/react/select-native";
import { ConfirmForm } from "~/components/confirm-form";
import { reviewState } from "~/components/reviewer-forms";
import { plainTitle } from "~/lib/a11y-names";
import { Panel } from "capsomer/react/panel";
import { Banner } from "capsomer/react/banner";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Link } from "capsomer/react/link";
import { Disclosure } from "capsomer/react/disclosure";
import { Pill } from "capsomer/react/status";
import "capsomer/disclosure.css";
import { MemberHead } from "~/components/member-parts";
import "~/styles/member.css";
import type { Route } from "./+types/review.$assignmentId";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { refuse, requireActor } from "~/lib/auth.server";
import { DeadlinePassedError, ValidationError, getDataAccess } from "~/lib/data-access";
import { formatDeadline, spaceSlashes } from "~/lib/format";
import { RichTextField } from "capsomer/react/rich-text-field";
import { BODY_TAGS } from "~/lib/richtext";
import { readForm } from "@dustinedwards/site-runtime/body";
import { FORM_LIMIT } from "~/lib/form.server";
import { RichText } from "capsomer/react/trusted-html";
import {
  ABSTRACT_LEVEL_LABELS,
  type AbstractLevel,
  CONFLICT_REASONS,
  CONFLICT_REASON_LABELS,
  DECISION_OUTCOME_ACTIONS,
  PRESENTATION_PREFERENCE_LABELS,
  type PresentationPreference,
} from "~/lib/vocab";
import "capsomer/toolbar.css";
import "capsomer/rich-text-field.css";

export const handle = { hydrate: true };

export function meta({ matches, loaderData }: Route.MetaArgs) {
  return privateMeta(
    pageTitle(matches, plainTitle(loaderData?.abstract.title ?? "", "Review an Abstract")),
  );
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);

  try {
    const [data, facts] = await Promise.all([
      da.reviews.getAssignmentForReview(actor, params.assignmentId),
      da.reviewFacts.forAssignment(actor, params.assignmentId),
    ]);
    // The authors as the meeting lets reviewers see them: at a meeting that hides them, none are sent.
    const { authors: _authors, ...rest } = data;
    return { ...rest, facts };
  } catch (error) {
    refuse(error, request, "review assignment");
  }
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "submit");

  try {
    if (intent === "conflict") {
      const abstractId = String(form.get("abstractId") ?? "");
      const reason = String(form.get("reason") ?? "");
      const note = String(form.get("note") ?? "");
      await da.reviews.declareConflict(actor, { abstractId, reason, note });
      return redirect("/review");
    }

    const recommendation = String(form.get("recommendation") ?? "");
    if (recommendation !== "accept" && recommendation !== "reject" && recommendation !== "revise") {
      return { error: "Choose a recommendation." };
    }

    await da.reviews.submit(actor, {
      assignmentId: params.assignmentId,
      recommendation,
      overallComment: String(form.get("overallComment") ?? ""),
      confidentialComment: String(form.get("confidentialComment") ?? ""),
      basedOn: Number(form.get("basedOn") ?? 0) || 0,
    });
    // My Reviews says it went, as My Abstracts does after a submit.
    return redirect("/review?sent=1");
  } catch (error) {
    if (error instanceof ValidationError || error instanceof DeadlinePassedError) {
      return { error: error.message };
    }
    refuse(error, request, "review assignment");
  }
}

const RECOMMENDATION_OPTIONS = [
  {
    value: "accept",
    label: DECISION_OUTCOME_ACTIONS.accept,
  },
  {
    value: "revise",
    label: DECISION_OUTCOME_ACTIONS.revise,
  },
  {
    value: "reject",
    label: DECISION_OUTCOME_ACTIONS.reject,
  },
] as const;
const RECOMMENDATION_LABELS: Record<string, string> = Object.fromEntries(
  RECOMMENDATION_OPTIONS.map((o) => [o.value, o.label]),
);
const recommendationWords = (value: string | null) =>
  value ? (RECOMMENDATION_LABELS[value] ?? value) : "None";

function AbstractSections({
  abstract,
}: {
  abstract: {
    background: string;
    methods: string;
    results: string;
    conclusions: string;
    bodyText: string;
  };
}) {
  const sections: Array<[string, string]> = [
    ["Background", abstract.background],
    ["Methods", abstract.methods],
    ["Results", abstract.results],
    ["Conclusions", abstract.conclusions],
    ["Abstract", abstract.bodyText],
  ];
  const filled = sections.filter(([, html]) => html.trim().length > 0);
  if (filled.length === 0) {
    return (
      <Text size="small" tone="muted">
        This abstract has no section content.
      </Text>
    );
  }
  return (
    <div className="member-read">
      {filled.map(([label, html]) => (
        <section key={label} className="member-read">
          {filled.length > 1 || label !== "Abstract" ? (
            <Title as="h3" size={5}>
              {label}
            </Title>
          ) : null}
          <RichText className="cap-text" html={html} />
        </section>
      ))}
    </div>
  );
}

export default function ReviewAbstract({ loaderData }: Route.ComponentProps) {
  const { assignment, edition, abstract, facts, review, otherReviews } = loaderData;
  const { people } = facts;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";

  const authorLine = people.authors
    .map((a) => `${a.firstName} ${a.lastName}`.trim())
    .filter(Boolean)
    .join(", ");
  const editable = !edition.deadlinePassed;
  const sent = review?.status === "submitted";

  return (
    <div className="member-page member-wide">
      <MemberHead
        crumbs={[
          { label: "My Reviews", href: "/review" },
          { label: plainTitle(abstract.title, "Untitled abstract") },
        ]}
        title={<RichText as="span" html={abstract.title} fallback="Untitled abstract" />}
        facts={
          <>
            <span>{edition.name}</span>
            {authorLine ? <span>{authorLine}</span> : null}
            {people.institutions.length > 0 ? <span>{people.institutions.join("; ")}</span> : null}
            {people.mentor ? <span>Mentor: {spaceSlashes(people.mentor)}</span> : null}
            {facts.topic ? <span>Topic: {facts.topic}</span> : null}
            {facts.level ? (
              <span>
                Level: {ABSTRACT_LEVEL_LABELS[facts.level as AbstractLevel] ?? facts.level}
              </span>
            ) : null}
            <span>
              Preference:{" "}
              {PRESENTATION_PREFERENCE_LABELS[facts.preference as PresentationPreference] ??
                facts.preference}
            </span>
            {facts.inCompetition ? <Pill tone="info">Student award competition</Pill> : null}
            {assignment.dueAt ? <span>Due {formatDeadline(assignment.dueAt)}</span> : null}
            <Pill tone={sent ? "ok" : "warn"}>{reviewState(sent)}</Pill>
          </>
        }
      />

      <FormStatus status={status} />

      <div className="member-split">
        <Panel title="Abstract">
          <AbstractSections abstract={abstract} />
        </Panel>

        <div className="member-page">
          {editable ? (
            <Panel title="Your Review">
              <Stack as={Form} method="post" gap={6}>
                <input type="hidden" name="basedOn" value={review?.submittedAt ?? 0} />
                <input type="hidden" name="intent" value="submit" />

                <FieldSet legend="Recommendation" required>
                  <Stack gap={3}>
                    {RECOMMENDATION_OPTIONS.map((option) => (
                      <Check
                        key={option.value}
                        type="radio"
                        name="recommendation"
                        value={option.value}
                        label={option.label}
                        required
                        defaultChecked={review?.recommendation === option.value}
                      />
                    ))}
                  </Stack>
                </FieldSet>

                <RichTextField
                  name="overallComment"
                  label="Overall comment"
                  tags={BODY_TAGS}
                  lines="multi"
                  initialHTML={review?.overallComment ?? ""}
                  help="Shared with the chairs and the other reviewers. Optional."
                />

                <RichTextField
                  name="confidentialComment"
                  label="Confidential comment to chairs"
                  tags={BODY_TAGS}
                  lines="multi"
                  initialHTML={review?.confidentialComment ?? ""}
                  help="Seen only by chairs and admins, not the authors. Optional."
                />

                <div className="member-actions">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="cap-btn"
                    data-variant="primary"
                  >
                    {sent ? "Update review" : "Submit review"}
                  </button>
                  <Link to="/review">Back to My Reviews</Link>
                </div>
              </Stack>
            </Panel>
          ) : (
            <Stack>
              <Banner tone="warn">
                The review deadline has passed. This review can no longer be edited.
              </Banner>
              {review ? (
                <Panel title="Your Review">
                  <Stack gap={3}>
                    <Text>
                      <Text as="span" weight="strong">
                        Recommendation:
                      </Text>{" "}
                      {recommendationWords(review.recommendation)}
                    </Text>
                    {review.overallComment ? (
                      <Stack gap={2}>
                        <Title as="h3" size={5}>
                          Overall Comment
                        </Title>
                        <RichText className="cap-text" html={review.overallComment} />
                      </Stack>
                    ) : null}
                  </Stack>
                </Panel>
              ) : null}
              <Link to="/review">Back to My Reviews</Link>
            </Stack>
          )}

          {otherReviews.length > 0 ? (
            <Panel title="Other Reviews" count={otherReviews.length}>
              <Stack gap={4}>
                {otherReviews.map((other) => (
                  <Stack key={other.id} gap={2}>
                    <Text>
                      <Text as="span" weight="strong">
                        {other.reviewerName}:
                      </Text>{" "}
                      {recommendationWords(other.recommendation)}
                    </Text>
                    {other.overallComment ? (
                      <RichText className="cap-text" html={other.overallComment} />
                    ) : null}
                  </Stack>
                ))}
              </Stack>
            </Panel>
          ) : null}

          {/* Declaring a conflict is refused once the review is sent or the deadline has passed, so it is not offered. */}
          {editable && !sent ? (
            <Disclosure summary="Have a conflict of interest?" variant="card">
              <ConfirmForm
                intent="conflict"
                fields={{ abstractId: abstract.id }}
                variant="danger"
                confirm={{
                  title: "Declare a conflict and remove this assignment?",
                  action: "Declare conflict",
                }}
                controls={
                  <>
                    <Field label="Reason">
                      <NativeSelect
                        id="reason"
                        name="reason"
                        required
                        defaultValue=""
                        options={[
                          { value: "", label: "Choose a reason", disabled: true },
                          ...CONFLICT_REASONS.map((value) => ({
                            value,
                            label: CONFLICT_REASON_LABELS[value],
                          })),
                        ]}
                      />
                    </Field>
                    <Field label="Note (optional)">
                      <textarea id="note" name="note" rows={2} className="cap-input" />
                    </Field>
                  </>
                }
              >
                I have a conflict
              </ConfirmForm>
            </Disclosure>
          ) : null}
        </div>
      </div>
    </div>
  );
}
