import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Form, redirect, useActionData, useNavigation } from "react-router";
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
import { DATE_TIME } from "~/lib/format";
import { formatDate } from "capsomer/behavior/time";
import { RichTextField } from "capsomer/react/rich-text-field";
import { BODY_TAGS } from "~/lib/richtext";
import { readForm } from "@dustinedwards/site-runtime/body";
import { FORM_LIMIT } from "~/lib/form.server";
import { confirmSubmit } from "capsomer/behavior/confirm-dialog";
import { RichText } from "capsomer/react/trusted-html";
import { DECISION_OUTCOME_ACTIONS } from "~/lib/vocab";
import "capsomer/toolbar.css";
import "capsomer/rich-text-field.css";

export const handle = { hydrate: true };

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Review abstract"));
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);

  try {
    const data = await da.reviews.getAssignmentForReview(actor, params.assignmentId);
    return data;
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
      scores: [],
      overallComment: String(form.get("overallComment") ?? ""),
      confidentialComment: String(form.get("confidentialComment") ?? ""),
      basedOn: Number(form.get("basedOn") ?? 0) || 0,
    });
    return redirect("/review");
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
    help: "Ready to present as it stands.",
  },
  {
    value: "revise",
    label: DECISION_OUTCOME_ACTIONS.revise,
    help: "Could be accepted after changes. Say what in your comment.",
  },
  {
    value: "reject",
    label: DECISION_OUTCOME_ACTIONS.reject,
    help: "Not suitable for this meeting.",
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
  const { assignment, edition, abstract, authors, review, otherReviews } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";

  const authorLine = authors
    .map((a) => `${a.firstName} ${a.lastName}`.trim())
    .filter(Boolean)
    .join(", ");
  const editable = !edition.deadlinePassed;
  const sent = review?.status === "submitted";

  return (
    <div className="member-page member-wide">
      <MemberHead
        crumbs={[{ label: "Review", href: "/review" }, { label: "This abstract" }]}
        title={<RichText as="span" html={abstract.title} fallback="Untitled abstract" />}
        facts={
          <>
            <span>{edition.name}</span>
            {authorLine ? <span>{authorLine}</span> : null}
            {assignment.dueAt ? <span>Due {formatDate(assignment.dueAt, DATE_TIME)}</span> : null}
            <Pill tone={sent ? "ok" : "warn"}>{sent ? "Review sent" : "To review"}</Pill>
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
            <Panel title="Your review">
              <Stack as={Form} method="post" gap={6}>
                <input type="hidden" name="basedOn" value={review?.submittedAt ?? 0} />
                <input type="hidden" name="intent" value="submit" />

                <Stack as="fieldset" gap={3} className="member-checks member-checks--stack">
                  <legend>
                    Recommendation <span className="member-help">(required)</span>
                  </legend>
                  {RECOMMENDATION_OPTIONS.map((option) => (
                    <label key={option.value} className="member-choice">
                      <span className="cap-check">
                        <input
                          type="radio"
                          name="recommendation"
                          value={option.value}
                          required
                          aria-describedby={`rec-${option.value}`}
                          defaultChecked={review?.recommendation === option.value}
                        />
                        <strong>{option.label}</strong>
                      </span>
                      <span id={`rec-${option.value}`} className="member-help">
                        {option.help}
                      </span>
                    </label>
                  ))}
                </Stack>

                <RichTextField
                  name="overallComment"
                  label="Overall comment"
                  tags={BODY_TAGS}
                  lines="multi"
                  initialHTML={review?.overallComment ?? ""}
                  help="Shared with the chairs and the other reviewers of this abstract. Optional."
                />

                <RichTextField
                  name="confidentialComment"
                  label="Confidential comment to chairs"
                  tags={BODY_TAGS}
                  lines="multi"
                  initialHTML={review?.confidentialComment ?? ""}
                  help="Seen only by chairs and admins, never by the authors. Optional."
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
                  <Link to="/review">Back to review</Link>
                </div>
                <Text size="small" tone="muted">
                  You can change your review until the review deadline.
                </Text>
              </Stack>
            </Panel>
          ) : (
            <Stack>
              <Banner tone="warn">
                The review deadline has passed. This review can no longer be edited.
              </Banner>
              {review ? (
                <Panel title="Your review">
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
                          Overall comment
                        </Title>
                        <RichText className="cap-text" html={review.overallComment} />
                      </Stack>
                    ) : null}
                  </Stack>
                </Panel>
              ) : null}
              <Link to="/review">Back to review</Link>
            </Stack>
          )}

          {otherReviews.length > 0 ? (
            <Panel title="Other reviews" count={otherReviews.length}>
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

          <Disclosure summary="Have a conflict of interest?" variant="card">
            <Stack gap={4}>
              <Text size="small" tone="muted">
                Declaring a conflict removes this assignment from your list.
              </Text>
              <Stack
                as={Form}
                method="post"
                onSubmit={(e) =>
                  confirmSubmit(e, {
                    title: "Declare a conflict and remove this assignment?",
                    action: "Declare conflict",
                  })
                }
                gap={4}
              >
                <input type="hidden" name="intent" value="conflict" />
                <input type="hidden" name="abstractId" value={abstract.id} />
                <Stack gap={2}>
                  <label htmlFor="reason" className="cap-field-label">
                    Reason
                  </label>
                  <select id="reason" name="reason" defaultValue="colleague" className="cap-select">
                    <option value="author">I am an author</option>
                    <option value="coauthor">I have co-authored with an author</option>
                    <option value="colleague">An author is a close colleague</option>
                    <option value="other">Other</option>
                  </select>
                </Stack>
                <Stack gap={2}>
                  <label htmlFor="note" className="cap-field-label">
                    Note (optional)
                  </label>
                  <textarea id="note" name="note" rows={2} className="cap-input" />
                </Stack>
                <div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="cap-btn"
                    data-variant="danger"
                  >
                    I have a conflict
                  </button>
                </div>
              </Stack>
            </Stack>
          </Disclosure>
        </div>
      </div>
    </div>
  );
}
