import "capsomer/breadcrumb.css";
import { Text, Title } from "capsomer/react/text";
import { Pill } from "capsomer/react/status";
import "~/styles/meetings.css";
import { Stack } from "capsomer/react/stack";
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import { ButtonLink, routerRenderLink } from "capsomer/react/link";
import type { Route } from "./+types/meetings.$slug.abstracts.$ref";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { joinParts } from "~/lib/format";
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
  const page = await da.publicAbstracts.getOne(params.slug, params.ref);
  if (!page) {
    throw new Response("Abstract not found.", { status: 404 });
  }
  return { edition: page.edition, abstract: page.abstract };
}

export default function AbstractPage({ loaderData }: Route.ComponentProps) {
  const { edition, abstract } = loaderData;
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
        <Text size="small" tone="muted">
          {`${SEASON_LABELS[edition.season]} ${edition.year} meeting · Abstract ${codeLabel}`}
        </Text>
        <RichText as="h1" className="cap-title" data-size="3" html={abstract.title} />
        {level || format || abstract.topic ? (
          <div className="cap-cluster">
            {level ? <Pill variant="outline">{level}</Pill> : null}
            {format ? <Pill variant="outline">{format}</Pill> : null}
            {abstract.topic ? <Pill variant="secondary">{abstract.topic}</Pill> : null}
          </div>
        ) : null}
      </Stack>

      {abstract.authors.length > 0 ? (
        <Stack as="section" gap={3} aria-labelledby="authors-heading">
          <Title as="h2" id="authors-heading" size={5}>
            Authors
          </Title>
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
                  <span>{joinParts([aff.institution, aff.department, aff.city, aff.country])}</span>
                </li>
              ))}
            </ol>
          ) : null}
        </Stack>
      ) : null}

      <Stack as="section" gap={3} aria-labelledby="abstract-heading">
        <Title as="h2" id="abstract-heading" size={5}>
          Abstract
        </Title>
        {abstract.bodyText ? (
          <RichText className="abstract-body" html={abstract.bodyText} />
        ) : (
          <Text tone="muted">No abstract text is on record.</Text>
        )}
      </Stack>

      <div className="abstract-pager">
        <ButtonLink to={`/meetings/${edition.slug}/abstracts`}>
          {`All ${edition.name} abstracts`}
        </ButtonLink>
      </div>
    </div>
  );
}
