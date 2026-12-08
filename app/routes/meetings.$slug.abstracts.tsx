import "capsomer/breadcrumb.css";
import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import "capsomer/filter-bar.css";
import "~/styles/meetings.css";
import { Form } from "react-router";
import { Panel } from "capsomer/react/panel";
import { ButtonLink, Link, routerRenderLink } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { Field } from "capsomer/react/field";
import { LevelFormatFields } from "~/components/level-format-fields";
import { FilterBar } from "capsomer/react/filter-bar";
import { countText } from "capsomer/content";
import type { Route } from "./+types/meetings.$slug.abstracts";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess, type PublicAbstractSummary } from "~/lib/data-access";
import { ABSTRACT_FORMAT_LABELS, ABSTRACT_LEVEL_LABELS, SEASON_LABELS } from "~/lib/vocab";
import { pageHead } from "~/lib/site-meta";
import { NO_TOPIC, dateRange, groupByTopic, programLinks, venueLine } from "~/lib/meeting-display";
import { Breadcrumb } from "capsomer/react/breadcrumb";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { RichText } from "capsomer/react/trusted-html";

export const headers = () => publicPageHeaders();

export function meta({ matches, location, loaderData }: Route.MetaArgs) {
  const edition = loaderData?.edition;
  return pageHead(matches, {
    path: location.pathname,
    pageType: "CollectionPage",
    name: edition ? `${edition.name} abstracts` : "Abstracts",
    description: edition
      ? `Accepted abstracts from the ${edition.name} of the Texas Branch ASM, by topic, level and format.`
      : "Accepted abstracts from a Texas Branch ASM meeting.",
  });
}

export async function loader({ context, params, request }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [listing, withProgram, programs, books] = await Promise.all([
    da.publicAbstracts.listForEdition(params.slug),
    da.programSessions.listSlugsWithProgram(),
    da.documents.listByCategory("program"),
    da.documents.listByCategory("abstract_book"),
  ]);
  if (!listing) {
    throw new Response("Meeting abstracts not found.", { status: 404 });
  }
  const programLink =
    programLinks([params.slug], new Set(withProgram), programs, books)[params.slug] ?? null;

  const url = new URL(request.url);
  const level = url.searchParams.get("level")?.trim() ?? "";
  const format = url.searchParams.get("format")?.trim() ?? "";
  const topic = url.searchParams.get("topic")?.trim() ?? "";

  let abstracts = listing.abstracts;
  if (level) abstracts = abstracts.filter((a) => a.level === level);
  if (format) abstracts = abstracts.filter((a) => a.format === format);
  if (topic === NO_TOPIC) {
    abstracts = abstracts.filter((a) => a.topic === null);
  } else if (topic) {
    abstracts = abstracts.filter((a) => a.topic === topic);
  }

  // Label the untopiced group from the full set: the oral presentations when
  // every untopiced abstract is oral, otherwise a neutral label so a stray
  // untopiced poster is not mislabeled. Used for both the filter and the heading.
  const untopiced = listing.abstracts.filter((a) => a.topic === null);
  const untopicedLabel =
    untopiced.length > 0 && untopiced.every((a) => a.format === "oral")
      ? "Oral presentations"
      : "Other presentations";

  return {
    edition: listing.edition,
    programLink,
    topics: listing.topics,
    abstracts,
    total: listing.abstracts.length,
    untopicedLabel,
    filters: { level, format, topic },
  };
}

function typeLabel(abstract: PublicAbstractSummary): string {
  // Fall back to the raw stored value when a level or format has no label, so an
  // unrecognized value degrades to plain text. Empty when the axis is unset.
  return [
    abstract.level ? (ABSTRACT_LEVEL_LABELS[abstract.level] ?? abstract.level) : "",
    abstract.format ? (ABSTRACT_FORMAT_LABELS[abstract.format] ?? abstract.format) : "",
  ]
    .filter((p) => p.length > 0)
    .join(" · ");
}

// What a reader should know about one meeting's list: the printed book had less than the others (the accessibility page
// says the same).
const LIST_NOTES: Record<string, string> = {
  "fall-2017":
    "The printed book for this meeting gives titles and presenters only, so these records have no abstract text.",
};

export default function MeetingAbstracts({ loaderData }: Route.ComponentProps) {
  const { edition, programLink, topics, abstracts, total, untopicedLabel, filters } = loaderData;
  const groups = groupByTopic(abstracts);
  const filtered = filters.level || filters.format || filters.topic;
  const when = [
    dateRange(edition.meetingStartsAt, edition.meetingEndsAt),
    venueLine(edition.venueName, edition.city),
  ]
    .filter((p) => p.length > 0)
    .join(" · ");

  return (
    <Stack gap={6}>
      <Breadcrumb
        renderLink={routerRenderLink}
        items={[
          { label: "Home", href: "/" },
          { label: "Meetings", href: "/meetings" },
          { label: `${edition.name} abstracts` },
        ]}
      />

      <Stack as="header" gap={3}>
        <Title as="h1" size={2}>
          {`${edition.name}: abstracts`}
        </Title>
        <Text tone="muted">{when || `${SEASON_LABELS[edition.season]} ${edition.year}`}</Text>
        <Text>
          {`${total} accepted ${total === 1 ? "abstract" : "abstracts"}, grouped by topic. Pick a topic to jump to it, or filter by level and format.`}
        </Text>
        {LIST_NOTES[edition.slug] ? <Text tone="muted">{LIST_NOTES[edition.slug]}</Text> : null}
        {programLink ? (
          <div className="cap-cluster">
            <ButtonLink to={programLink.href}>{programLink.label}</ButtonLink>
          </div>
        ) : null}
      </Stack>

      <details className="abstracts-filters" open={Boolean(filtered)}>
        <summary>
          Filter by level, format or topic
          {filtered ? " (on)" : ""}
        </summary>
        <Panel>
          <FilterBar
            label="Filter abstracts"
            Form={Form}
            applyVariant="primary"
            clearLabel="Clear"
            clearHref={filtered ? `/meetings/${edition.slug}/abstracts` : null}
            renderLink={routerRenderLink}
            count={countText(abstracts.length, total, { noun: "abstract", plural: "abstracts" })}
          >
            <LevelFormatFields level={filters.level} format={filters.format} />
            <Field label="Topic">
              <select id="topic" name="topic" defaultValue={filters.topic} className="cap-select">
                <option value="">All topics</option>
                {topics.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
                <option value={NO_TOPIC}>{untopicedLabel}</option>
              </select>
            </Field>
          </FilterBar>
        </Panel>
      </details>

      {groups.length > 1 ? (
        <nav className="abstracts-jump" aria-labelledby="jump-heading">
          <Title as="h2" id="jump-heading" size={5}>
            Jump to a topic
          </Title>
          <ul>
            {groups.map((group, i) => (
              <li key={group.topic ?? NO_TOPIC}>
                <a href={`#topic-${i}`}>
                  {group.topic ?? untopicedLabel}
                  <span className="abstracts-count">{group.abstracts.length}</span>
                </a>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}

      {total === 0 ? (
        <Empty kind="nothing-yet" title="No abstracts are on record for this meeting." />
      ) : groups.length === 0 ? (
        <Empty
          kind="no-match"
          title="No abstracts match these filters. Try a different level, format or topic."
          action={<Link to={`/meetings/${edition.slug}/abstracts`}>Clear the filters</Link>}
        />
      ) : (
        <Stack gap={7}>
          {groups.map((group, i) => {
            const label = group.topic ?? untopicedLabel;
            return (
              <section
                key={group.topic ?? NO_TOPIC}
                aria-labelledby={`topic-${i}`}
                className="abstracts-group"
              >
                <div className="abstracts-group-head">
                  <Title as="h2" id={`topic-${i}`} size={4}>
                    {label}
                    <span className="abstracts-count">{group.abstracts.length}</span>
                  </Title>
                  {groups.length > 1 ? <a href="#jump-heading">Back to topics</a> : null}
                </div>
                <ul className="abstract-rows" aria-labelledby={`topic-${i}`}>
                  {group.abstracts.map((abstract) => (
                    <li key={abstract.id} className="abstract-row">
                      <span className="abstract-row-code">{abstract.code ?? abstract.number}</span>
                      <span className="abstract-row-main">
                        <Link to={`/meetings/${edition.slug}/abstracts/${abstract.id}`}>
                          <RichText as="span" html={abstract.title} />
                        </Link>
                        {abstract.authors.length > 0 ? (
                          <span className="abstracts-authors">
                            {abstract.authors.map((a) => a.name).join(", ")}
                          </span>
                        ) : null}
                      </span>
                      <span className="abstract-row-type">{typeLabel(abstract)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </Stack>
      )}
    </Stack>
  );
}
