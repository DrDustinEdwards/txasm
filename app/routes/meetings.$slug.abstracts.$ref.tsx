import "capsomer/breadcrumb.css";
import { Text, Title } from "capsomer/react/text";
import "~/styles/meetings.css";
import { Stack } from "capsomer/react/stack";
import { Link, routerRenderLink } from "capsomer/react/link";
import { redirect } from "react-router";
import type { Route } from "./+types/meetings.$slug.abstracts.$ref";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { joinParts } from "~/lib/format";
import { dateRange, venueLine } from "~/lib/meeting-display";
import { AbstractSlotLine } from "~/components/abstract-slot";
import { ABSTRACT_FORMAT_LABELS, ABSTRACT_LEVEL_LABELS, meetingName } from "~/lib/vocab";
import { abstractHead, pageHead, siteNameOf } from "~/lib/site-meta";
import { Breadcrumb } from "capsomer/react/breadcrumb";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { RichText } from "capsomer/react/trusted-html";

export const headers = () => publicPageHeaders();

export function meta({ params, matches, location, loaderData }: Route.MetaArgs) {
  if (!loaderData) {
    return pageHead(matches, {
      path: location.pathname,
      name: `Abstract ${params.ref}`,
      description: `An abstract from a ${siteNameOf(matches)} meeting.`,
    });
  }
  return abstractHead(matches, location.pathname, loaderData);
}

// Two Fall 2024 abstracts were added by hand with a fix's name as their id. They have ordinary ids now
// (completeness-2026-12-24/abstract-ids.sql), and their old addresses move there.
const RENAMED_IDS: Record<string, string> = {
  "fix-r3b-f24-ugp18": "b3a76e03-2b68-4853-af6d-f089ee2050f8",
  "fix-r3b-f24-ugp20": "fd752e44-fc1d-497d-8389-689b25be51a6",
};

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  // The abstract's own id, not its place in the list: an acceptance or a withdrawal moves places, and an old link must not open another paper.
  // With its previous and next in the order the meeting's abstracts page lists them (by topic).
  // Its slot on the program, once the program is published: the day, time and room a presenter or a visitor looks for.
  const [page, slots] = await Promise.all([
    da.publicAbstracts.getOne(params.slug, params.ref),
    da.program.slotsFor([params.ref]),
  ]);
  if (!page) {
    const renamed = RENAMED_IDS[params.ref];
    if (renamed) {
      throw redirect(
        new URL(`/meetings/${params.slug}/abstracts/${renamed}`, request.url).href,
        301,
      );
    }
    throw new Response("Not found", { status: 404 });
  }
  const slot = slots.get(params.ref);
  return { ...page, slot: slot?.editionSlug === params.slug ? slot : null };
}

export default function AbstractPage({ loaderData }: Route.ComponentProps) {
  const { edition, abstract, alsoPresented, prev, next, slot } = loaderData;
  const slotLabel = (a: (typeof alsoPresented)[number]) =>
    [
      a.code ?? String(a.number),
      a.level ? (ABSTRACT_LEVEL_LABELS[a.level] ?? a.level) : null,
      a.format ? (ABSTRACT_FORMAT_LABELS[a.format] ?? a.format) : null,
      a.topic,
    ]
      .filter(Boolean)
      .join(" · ");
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
    <Stack gap={6}>
      <Breadcrumb
        renderLink={routerRenderLink}
        items={[
          { label: "Home", href: "/" },
          { label: "Meetings", href: "/meetings" },
          {
            label: meetingName(edition.season, edition.year),
            href: `/meetings/${edition.slug}`,
          },
          { label: "Abstracts", href: `/meetings/${edition.slug}/abstracts` },
          { label: `Abstract ${codeLabel}` },
        ]}
      />

      <Stack as="header" gap={3}>
        <RichText as="h1" className="cap-title" data-size="2" html={abstract.title} />
        <Stack gap={1}>
          <Text>{[codeLabel, level, format, abstract.topic].filter(Boolean).join(" · ")}</Text>
          {alsoPresented.map((twin) => (
            <Text key={twin.id}>
              Also presented as{" "}
              <Link to={`/meetings/${edition.slug}/abstracts/${twin.id}`}>{slotLabel(twin)}</Link>
            </Text>
          ))}
          {when ? <Text tone="muted">{when}</Text> : null}
        </Stack>
        {slot ? (
          <AbstractSlotLine
            slot={slot}
            calendarHref={`/meetings/${edition.slug}/abstracts/${abstract.id}/calendar.ics`}
          />
        ) : null}
      </Stack>

      {abstract.authors.length > 0 ? (
        <Stack as="section" gap={3} aria-labelledby="authors-heading">
          <Title as="h2" id="authors-heading" size={5} className="cap-sr-only">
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
                  <sup>{aff.ordinal}</sup>{" "}
                  <span>
                    {joinParts([
                      aff.institution,
                      aff.department,
                      aff.city,
                      aff.region,
                      aff.country,
                    ])}
                  </span>
                </li>
              ))}
            </ol>
          ) : null}
        </Stack>
      ) : null}

      <Stack as="section" gap={3} aria-labelledby="abstract-heading">
        <Title as="h2" id="abstract-heading" size={5} className="cap-sr-only">
          Abstract
        </Title>
        {abstract.bodyText ? (
          <RichText className="abstract-body" html={abstract.bodyText} />
        ) : (
          <Text tone="muted">No abstract text.</Text>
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
            className="abstract-pager-link"
            to={`/meetings/${edition.slug}/abstracts/${next.id}`}
          >
            <span>Next abstract, {next.code}</span>
            <RichText as="span" html={next.title} />
          </Link>
        ) : null}
      </nav>
    </Stack>
  );
}
