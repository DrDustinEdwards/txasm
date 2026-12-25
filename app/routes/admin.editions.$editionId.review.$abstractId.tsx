import { htmlToText, plural } from "@drdustinedwards/site-helpers/text";
import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { ButtonLink } from "capsomer/react/link";
import { Banner } from "capsomer/react/banner";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import type { Route } from "./+types/admin.editions.$editionId.review.$abstractId";
import { AdminPage } from "~/components/admin-page";
import { ConfirmForm } from "~/components/confirm-form";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { refuse, requireChairEdition } from "~/lib/auth.server";
import { ValidationError } from "~/lib/data-access";
import { DATE_MEDIUM, DATE_TIME } from "~/lib/format";
import { FactList } from "~/components/fact-list";
import {
  ABSTRACT_STATUS_LABELS,
  DECISION_OUTCOME_ACTIONS,
  PRESENTATION_PREFERENCE_LABELS,
  type AbstractStatus,
  type DecisionOutcome,
  type PresentationPreference,
} from "~/lib/vocab";
import { formatDate } from "capsomer/behavior/time";
import { RichText } from "capsomer/react/trusted-html";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Reviews"));
}

// What the edit page did, when it sent the chair back here.
const DONE: Record<string, string> = {
  saved: "Changes saved.",
  withdrawn: "Abstract withdrawn.",
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);

  let abstract;
  try {
    abstract = await da.abstracts.get(actor, params.abstractId);
  } catch (error) {
    refuse(error, request, "abstract");
  }
  // The abstract has to be this meeting's: its reviews and confidential comments stay with this meeting's chairs.
  if (abstract.editionId !== edition.id) throw new Response("Not found", { status: 404 });

  // A chair's own abstract is read by another chair or an admin; they see no reviews of it.
  let withheld = false;
  let reviews: Awaited<ReturnType<typeof da.reviews.listForAbstract>> = [];
  try {
    reviews = await da.reviews.listForAbstract(actor, params.abstractId);
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    withheld = true;
  }
  // The facts a chair decides on. A chair's own abstract is read as its author reads it: its decision only once released
  // (getForAbstract), and its authors only where getForEdit lets that person in.
  const [decision, edit, category] = await Promise.all([
    withheld ? null : da.decisions.getForAbstract(actor, abstract.id),
    da.abstracts.getForEdit(actor, abstract.id).catch(() => null),
    abstract.categoryId
      ? da.abstractCategories.listForSubmission(edition.id).then(
          (list) => list.find((c) => c.id === abstract.categoryId)?.name ?? null,
          () => null,
        )
      : null,
  ]);
  const facts: { label: string; value: string }[] = [
    {
      label: "Status",
      value: ABSTRACT_STATUS_LABELS[abstract.status as AbstractStatus] ?? abstract.status,
    },
    ...(edit && edit.authors.length > 0
      ? [
          {
            label: "Authors",
            value: edit.authors.map((a) => `${a.firstName} ${a.lastName}`).join(", "),
          },
        ]
      : []),
    ...(category ? [{ label: "Category", value: String(category) }] : []),
    {
      label: "Presentation Preference",
      value:
        PRESENTATION_PREFERENCE_LABELS[abstract.presentationPreference as PresentationPreference] ??
        String(abstract.presentationPreference),
    },
    ...(abstract.submittedAt
      ? [{ label: "Submitted", value: formatDate(abstract.submittedAt, DATE_MEDIUM) ?? "" }]
      : []),
    ...(decision
      ? [
          {
            label: "Decision",
            value: `${DECISION_OUTCOME_ACTIONS[decision.outcome as DecisionOutcome] ?? decision.outcome}${decision.presentationType ? `, ${decision.presentationType}` : ""}`,
          },
        ]
      : []),
  ];
  return {
    edition,
    abstract: {
      id: abstract.id,
      title: abstract.title,
      status: abstract.status,
      bodyText: abstract.bodyText,
    },
    done: DONE[new URL(request.url).searchParams.get("done") ?? ""] ?? null,
    facts,
    reviews,
    withheld,
  };
}

function recommendationLabel(value: string | null) {
  return value
    ? (DECISION_OUTCOME_ACTIONS[value as DecisionOutcome] ?? value)
    : "No recommendation";
}

const REC_TONES = { accept: "ok", revise: "warn", reject: "muted" } as const;

export default function AbstractReviews({ loaderData }: Route.ComponentProps) {
  const { edition, abstract, facts, reviews, withheld, done } = loaderData;
  const editPage = `/abstracts/${abstract.id}/edit`;
  return (
    <AdminPage
      title={<RichText as="span" html={abstract.title} fallback="an untitled abstract" />}
      edition={edition}
      current="Reviews"
      parent={{ label: "Reviewers", href: `/admin/editions/${edition.id}/review` }}
      badges={withheld ? null : <Pill tone="muted">{plural(reviews.length, "review")}</Pill>}
      actions={
        <>
          <ButtonLink to={`/admin/editions/${edition.id}/decisions`} variant="primary">
            Open Decisions
          </ButtonLink>
          {withheld || abstract.status === "withdrawn" ? null : (
            <>
              <ButtonLink to={editPage}>Edit Abstract</ButtonLink>
              <ConfirmForm
                intent="withdraw"
                fields={{}}
                action={editPage}
                variant="danger"
                confirm={{
                  title: "Withdraw this abstract?",
                  lead: "It leaves the meeting, and its author is emailed. You cannot undo this.",
                  action: "Withdraw Abstract",
                }}
              >
                Withdraw Abstract
              </ConfirmForm>
            </>
          )}
        </>
      }
    >
      {done ? <Banner tone="ok">{done}</Banner> : null}
      <FactList facts={facts} />
      {abstract.bodyText && htmlToText(abstract.bodyText).trim() ? (
        <Stack as="section" gap={3} aria-labelledby="abstract-heading">
          <Title as="h2" size={4} id="abstract-heading">
            Abstract
          </Title>
          <RichText className="cap-text" html={abstract.bodyText} />
        </Stack>
      ) : null}
      {withheld ? (
        <Banner tone="info">
          This is your own abstract or your student's. Another chair or an admin reads its reviews
          and decides it.
        </Banner>
      ) : reviews.length === 0 ? (
        <Empty
          kind="nothing-yet"
          title="No reviews submitted yet."
          action={
            <ButtonLink to={`/admin/editions/${edition.id}/review`}>
              Check Who Is Assigned
            </ButtonLink>
          }
        />
      ) : (
        <Stack as="section" gap={3} aria-labelledby="reviews-heading">
          <Title as="h2" size={4} id="reviews-heading">
            Reviews
          </Title>
          <ul className="divided" aria-label="Reviews">
            {reviews.map((review) => (
              <li key={review.id} className="row-pad">
                <Stack gap={3}>
                  <div className="cap-spread">
                    <span className="cap-cluster">
                      <strong>{review.reviewerName || review.reviewerEmail}</strong>
                      <Pill
                        tone={REC_TONES[review.recommendation as keyof typeof REC_TONES] ?? "muted"}
                      >
                        {recommendationLabel(review.recommendation)}
                      </Pill>
                    </span>
                    <Text as="span" size="small" tone="muted">
                      {review.submittedAt ? formatDate(review.submittedAt, DATE_TIME) : null}
                    </Text>
                  </div>
                  {review.overallComment ? (
                    <Stack gap={1}>
                      <Text as="h3" size="small" weight="strong">
                        Comment to the Chairs and Reviewers
                      </Text>
                      <RichText
                        className="cap-text"
                        data-size="small"
                        html={review.overallComment}
                      />
                    </Stack>
                  ) : null}
                  {review.confidentialComment ? (
                    <Banner
                      tone="warn"
                      title="Confidential Comment to Chairs"
                      body={
                        <RichText
                          className="cap-text"
                          data-size="small"
                          html={review.confidentialComment}
                        />
                      }
                    />
                  ) : null}
                </Stack>
              </li>
            ))}
          </ul>
        </Stack>
      )}
    </AdminPage>
  );
}
