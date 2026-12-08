import "capsomer/breadcrumb.css";
import { Text, Title } from "capsomer/react/text";
import { Pill } from "capsomer/react/status";
import "~/styles/meetings.css";
import { Stack } from "capsomer/react/stack";
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import { ButtonLink, Link, routerRenderLink } from "capsomer/react/link";
import type { Route } from "./+types/meetings.$slug.abstracts.$ref";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { joinParts } from "~/lib/format";
import { dateRange, groupByTopic, venueLine } from "~/lib/meeting-display";
import { ABSTRACT_FORMAT_LABELS, ABSTRACT_LEVEL_LABELS, SEASON_LABELS } from "~/lib/vocab";
import { SITE_NAME, pageHead } from "~/lib/site-meta";
import { Breadcrumb } from "capsomer/react/breadcrumb";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { RichText } from "capsomer/react/trusted-html";

export const headers = () => publicPageHeaders();

export function meta({ params, matches, location, loaderData }: Route.MetaArgs) {
  const abstract = loaderData?.abstract;
  const title = abstract ? htmlToText(abstract.title) : `Abstract ${params.ref}`;
  const authors = abstract?.authors.map((a) => a.name).join(", ");
  return pageHead(matches, {
    path: location.pathname,
    name: title,
    breadcrumbs: loaderData && [
      { name: SITE_NAME, path: "/" },
      { name: "Meetings", path: "/meetings" },
      { name: `${loaderData.edition.name} abstracts`, path: `/meetings/${params.slug}/abstracts` },
      { name: title, path: location.pathname },
    ],
    description: loaderData
      ? `${authors ? `${authors}. ` : ""}Abstract from the ${loaderData.edition.name} of the Texas Branch ASM.`
      : "An abstract from a Texas Branch ASM meeting.",
  });
}

export async function loader({ context, params }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  // The abstract's own id, not its place in the list: an acceptance or a withdrawal moves places, and an old link must not open another paper.
  const [page, listing] = await Promise.all([
    da.publicAbstracts.getOne(params.slug, params.ref),
    da.publicAbstracts.listForEdition(params.slug),
  ]);
  if (!page) {
    throw new Response("Abstract not found.", { status: 404 });
  }
  // Previous and next in the order the meeting's abstracts page lists them (by topic).
  const ordered = groupByTopic(listing?.abstracts ?? []).flatMap((g) => g.abstracts);
  const at = ordered.findIndex((a) => a.id === page.abstract.id);
  const pick = (a: (typeof ordered)[number] | undefined) =>
    a ? { id: a.id, title: a.title, code: a.code ?? String(a.number) } : null;
  return {
    edition: page.edition,
    abstract: page.abstract,
    prev: at > 0 ? pick(ordered[at - 1]) : null,
    next: at >= 0 ? pick(ordered[at + 1]) : null,
  };
}

export default function AbstractPage({ loaderData }: Route.ComponentProps) {
  const { edition, abstract, prev, next } = loaderData;
  const when = [
    dateRange(edition.meetingStartsAt, edition.meetingEndsAt),
    venueLine(edition.venueName, edition.city),
  ]
    .filter((p) => p.length > 0)
    .join(" · ");
  const codeLabel = abstract.code ?? String(abstract.number);
  const level = abstract.level ? (ABSTRACT_LEVEL_LABELS[abstract.level] ?? abstract.level) : null;
  const format = abstract.format
    ? (ABSTRACT_FORMAT_LABELS[abstract.format] ?? abstract.format)
    : null;

  return (
    <div className="cap-column cap-stack" data-width="reading" data-gap="6">
      <Breadcrumb
        renderLink={routerRenderLink}
        items={[
          { label: "Home", href: "/" },
          { label: "Meetings", href: "/meetings" },
          {
            label: `${SEASON_LABELS[edition.season]} ${edition.year} abstracts`,
            href: `/meetings/${edition.slug}/abstracts`,
          },
          { label: `Abstract ${codeLabel}` },
        ]}
      />

      <Stack as="header" gap={4}>
        <Stack gap={1}>
          <Text size="small" tone="muted">
            {`${SEASON_LABELS[edition.season]} ${edition.year} meeting · Abstract ${codeLabel}`}
          </Text>
          {when ? (
            <Text size="small" tone="muted">
              {when}
            </Text>
          ) : null}
        </Stack>
        <RichText as="h1" className="cap-title" data-size="3" html={abstract.title} />
        {level || format || abstract.topic ? (
          <div className="cap-cluster">
            {level ? <Pill variant="outline">{level}</Pill> : null}
            {format ? <Pill variant="outline">{format}</Pill> : null}
            {abstract.topic ? <Pill variant="secondary">{abstract.topic}</Pill> : null}
          </div>
        ) : null}
      </Stack>

      <Stack as="section" gap={3} aria-labelledby="authors-heading">
        <Title as="h2" id="authors-heading" size={5}>
          Authors
        </Title>
        {abstract.authors.length === 0 ? (
          <Text tone="muted">The authors of this abstract are not on record.</Text>
        ) : (
          <>
            <ul className="abstract-authors">
              {abstract.authors.map((author, i) => {
                const roles = [
                  author.isPresenting ? "presenting" : "",
                  author.isCorresponding ? "corresponding" : "",
                ].filter((p) => p.length > 0);
                return (
                  <li key={`${author.name}-${i}`}>
                    <strong>{author.name}</strong>
                    {author.affiliationOrdinals.length > 0 ? (
                      <sup>{author.affiliationOrdinals.join(",")}</sup>
                    ) : null}
                    {roles.length > 0 ? (
                      <span className="abstract-role">{` (${roles.join(", ")})`}</span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            {abstract.affiliations.length > 0 ? (
              <ol className="abstract-affiliations" aria-label="Affiliations">
                {abstract.affiliations.map((aff) => (
                  <li key={aff.ordinal}>
                    <sup>{aff.ordinal}</sup>
                    <span>
                      {joinParts([aff.institution, aff.department, aff.city, aff.country])}
                    </span>
                  </li>
                ))}
              </ol>
            ) : null}
          </>
        )}
      </Stack>

      <Stack as="section" gap={3} aria-labelledby="abstract-heading">
        <Title as="h2" id="abstract-heading" size={5}>
          Abstract
        </Title>
        {abstract.bodyText ? (
          <RichText className="abstract-body" html={abstract.bodyText} />
        ) : (
          <Text tone="muted">
            The text of this abstract is not on record here. Its title, authors and topic are above.
          </Text>
        )}
      </Stack>

      <nav className="abstract-pager" aria-label="More abstracts from this meeting">
        {prev ? (
          <Link
            className="abstract-pager-link"
            to={`/meetings/${edition.slug}/abstracts/${prev.id}`}
          >
            <span>Previous abstract, {prev.code}</span>
            <RichText as="span" html={prev.title} />
          </Link>
        ) : null}
        {next ? (
          <Link
            className="abstract-pager-link abstract-pager-next"
            to={`/meetings/${edition.slug}/abstracts/${next.id}`}
          >
            <span>Next abstract, {next.code}</span>
            <RichText as="span" html={next.title} />
          </Link>
        ) : null}
      </nav>

      <div>
        <ButtonLink
          to={`/meetings/${edition.slug}/abstracts`}
        >{`All ${edition.name} abstracts`}</ButtonLink>
      </div>
    </div>
  );
}
