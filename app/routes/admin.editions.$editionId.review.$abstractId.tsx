import { plural } from "@drdustinedwards/site-helpers/text";
import { Text } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { ButtonLink } from "capsomer/react/link";
import { Banner } from "capsomer/react/banner";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import type { Route } from "./+types/admin.editions.$editionId.review.$abstractId";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { refuse, requireChairEdition } from "~/lib/auth.server";
import { ValidationError } from "~/lib/data-access";
import { DATE_TIME } from "~/lib/format";
import { DECISION_OUTCOME_ACTIONS, type DecisionOutcome } from "~/lib/vocab";
import { formatDate } from "capsomer/behavior/time";
import { RichText } from "capsomer/react/trusted-html";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Reviews"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);

  let abstract;
  try {
    abstract = await da.abstracts.get(actor, params.abstractId);
  } catch (error) {
    refuse(error, request, "abstract");
  }

  // A chair's own abstract is read by another chair or an admin; they see no reviews of it.
  let withheld = false;
  let reviews: Awaited<ReturnType<typeof da.reviews.listForAbstract>> = [];
  try {
    reviews = await da.reviews.listForAbstract(actor, params.abstractId);
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    withheld = true;
  }
  return {
    edition,
    abstract: { id: abstract.id, title: abstract.title },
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
  const { edition, abstract, reviews, withheld } = loaderData;
  return (
    <AdminPage
      title={<RichText as="span" html={abstract.title} fallback="an untitled abstract" />}
      edition={edition}
      current="Reviews"
      parent={{ label: "Reviewers", href: `/admin/editions/${edition.id}/review` }}
      badges={withheld ? null : <Pill tone="muted">{plural(reviews.length, "review")}</Pill>}
      actions={
        <ButtonLink to={`/admin/editions/${edition.id}/decisions`} variant="primary">
          Open Decisions
        </ButtonLink>
      }
    >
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
        <>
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
                      <Text as="h2" size="small" weight="strong">
                        Comment to the Author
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
        </>
      )}
    </AdminPage>
  );
}
