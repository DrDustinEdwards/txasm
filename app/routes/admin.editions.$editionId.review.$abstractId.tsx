import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { ButtonLink } from "capsomer/react/link";
import { Banner } from "capsomer/react/banner";
import { Empty } from "capsomer/react/empty";
import { StaticStatTile, StatTiles } from "capsomer/react/stat-tile";
import { Pill } from "capsomer/react/status";
import "capsomer/stat-tile.css";
import type { Route } from "./+types/admin.editions.$editionId.review.$abstractId";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireChair } from "~/lib/auth.server";
import { orNotFound, getDataAccess } from "~/lib/data-access";
import { DATE_TIME } from "~/lib/format";
import { DECISION_OUTCOME_ACTIONS, type DecisionOutcome } from "~/lib/vocab";
import { formatDate } from "capsomer/behavior/time";
import { RichText } from "capsomer/react/trusted-html";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Reviews"));
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireChair(request, params.editionId);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);

  const abstract = await orNotFound(da.abstracts.get(actor, params.abstractId));

  const reviews = await da.reviews.listForAbstract(actor, params.abstractId);
  return {
    editionId: params.editionId,
    abstract: { id: abstract.id, title: abstract.title },
    reviews,
  };
}

function recommendationLabel(value: string | null) {
  return value
    ? (DECISION_OUTCOME_ACTIONS[value as DecisionOutcome] ?? value)
    : "No recommendation";
}

const REC_TONES = { accept: "ok", revise: "warn", reject: "muted" } as const;

export default function AbstractReviews({ loaderData }: Route.ComponentProps) {
  const { editionId, abstract, reviews } = loaderData;
  const counts = { accept: 0, revise: 0, reject: 0 };
  for (const r of reviews) {
    if (r.recommendation && r.recommendation in counts) {
      counts[r.recommendation as keyof typeof counts] += 1;
    }
  }

  return (
    <Stack gap={6}>
      <Stack gap={3}>
        <Text as="span" size="small" tone="muted">
          Reviews for
        </Text>
        <Title as="h1" size={3}>
          <RichText as="span" html={abstract.title} fallback="an untitled abstract" />
        </Title>
        <div className="cap-cluster">
          <ButtonLink to={`/admin/editions/${editionId}/review`} size="sm">
            Assign reviewers
          </ButtonLink>
          <ButtonLink to={`/admin/editions/${editionId}/decisions`} size="sm">
            Decisions
          </ButtonLink>
        </div>
      </Stack>

      {reviews.length === 0 ? (
        <Empty
          kind="nothing-yet"
          title="No reviews submitted yet."
          action={
            <ButtonLink to={`/admin/editions/${editionId}/review`}>
              Check who is assigned
            </ButtonLink>
          }
        />
      ) : (
        <>
          <div className="tiles-compact">
            <StatTiles label="Recommendations" layout="grid">
              <StaticStatTile label="Accept" figure={counts.accept} />
              <StaticStatTile label="Ask for changes" figure={counts.revise} />
              <StaticStatTile label="Decline" figure={counts.reject} />
            </StatTiles>
          </div>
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
                        Comment to the author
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
                      title="Confidential comment to chairs"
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
    </Stack>
  );
}
