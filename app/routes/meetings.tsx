import { Stack } from "capsomer/react/stack";
import "capsomer/row-list.css";
import "capsomer/disclosure.css";
import "~/styles/meetings.css";
import { Text, Title } from "capsomer/react/text";
import { Form } from "react-router";
import { routerRenderLink } from "capsomer/react/link";
import { Row, RowList } from "capsomer/react/row-list";
import { Panel } from "capsomer/react/panel";
import { Link, ButtonLink } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { Field } from "capsomer/react/field";
import { LevelFormatFields } from "~/components/level-format-fields";
import type { Route } from "./+types/meetings";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { SEASON_LABELS, type AbstractFormat, type AbstractLevel } from "~/lib/vocab";
import { dateRange, groupByDecade, programLinks, venueLine } from "~/lib/meeting-display";
import { pageHead } from "~/lib/site-meta";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { RichText } from "capsomer/react/trusted-html";
import { formatDate } from "capsomer/behavior/time";
import { SearchCount, SearchPager, searchPaging } from "~/components/search-paging";
import { DATE_TIME } from "~/lib/format";

export const headers = () => publicPageHeaders();

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: "/meetings",
    pageType: "CollectionPage",
    name: "Meetings",
    description:
      "Past meetings of the Texas Branch ASM, their programs, and their abstract archives. Search accepted abstracts by author, title, or topic.",
  });
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [meetings, upcoming, withProgram, programs, books] = await Promise.all([
    da.editions.listPublic(),
    da.editions.listUpcoming(),
    da.programSessions.listSlugsWithProgram(),
    da.documents.listByCategory("program"),
    da.documents.listByCategory("abstract_book"),
  ]);
  // Only links that lead somewhere: most older meetings have no built program, some have a PDF.
  const links = programLinks(
    meetings.map((m) => m.slug),
    new Set(withProgram),
    programs,
    books,
  );

  const url = new URL(request.url);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const level = url.searchParams.get("level")?.trim() ?? "";
  const format = url.searchParams.get("format")?.trim() ?? "";
  const meeting = url.searchParams.get("meeting")?.trim() ?? "";

  const pageParam = Number(url.searchParams.get("page"));

  const hasQuery = Boolean(q || level || format || meeting);
  const found = hasQuery
    ? await da.publicAbstracts.search(
        q,
        {
          level: (level || undefined) as AbstractLevel | undefined,
          format: (format || undefined) as AbstractFormat | undefined,
          meeting: meeting || undefined,
        },
        pageParam,
      )
    : null;

  return {
    meetings,
    upcoming,
    links,
    q,
    level,
    format,
    meeting,
    results: found?.results ?? null,
    paging: found ? searchPaging(url, found) : null,
  };
}

export default function Meetings({ loaderData }: Route.ComponentProps) {
  const { meetings, upcoming, links, q, level, format, meeting, results, paging } = loaderData;
  const decades = groupByDecade(meetings);
  const earliest = meetings.reduce((min, m) => Math.min(min, m.year), Infinity);
  const latest = meetings.reduce((max, m) => Math.max(max, m.year), -Infinity);
  const totalAbstracts = meetings.reduce((sum, m) => sum + m.abstractCount, 0);
  const filtersOpen = Boolean(level || format || meeting);

  return (
    <Stack gap={7}>
      <Stack as="header" gap={3}>
        <Title as="h1" size={2}>
          Meetings
        </Title>
        <Text>
          {meetings.length > 0
            ? `${meetings.length} meetings on record here, ${earliest} to ${latest}, with ${totalAbstracts.toLocaleString("en-US")} accepted abstracts. `
            : "The Texas Branch ASM meets in the spring and the fall. "}
          <Link to="/trail">See every meeting since 1941</Link>.
        </Text>
      </Stack>

      {upcoming.length > 0 ? (
        <Stack as="section" gap={4} aria-labelledby="upcoming-heading">
          <Title as="h2" id="upcoming-heading" size={4}>
            Upcoming
          </Title>
          {upcoming.map((m) => (
            <Panel key={m.slug}>
              <div className="meetings-upcoming">
                <div>
                  <Title as="h3" size={5}>
                    {m.name}
                  </Title>
                  <Text tone="muted">
                    {[dateRange(m.meetingStartsAt, m.meetingEndsAt), venueLine(m.venueName, m.city)]
                      .filter((p) => p.length > 0)
                      .join(" · ")}
                  </Text>
                </div>
                <div className="cap-cluster">
                  {m.registration === "open" ? (
                    <ButtonLink
                      to={`/meetings/${m.slug}/register`}
                      variant="primary"
                      data-no-prefetch
                    >
                      {`Register${m.registrationClosesAt ? ` by ${formatDate(m.registrationClosesAt, DATE_TIME)}` : ""}`}
                    </ButtonLink>
                  ) : null}
                  {m.submission === "open" ? (
                    <ButtonLink to={`/submit/${m.slug}`}>
                      {`Submit an abstract${m.submissionDeadline ? ` by ${formatDate(m.submissionDeadline, DATE_TIME)}` : ""}`}
                    </ButtonLink>
                  ) : null}
                </div>
              </div>
            </Panel>
          ))}
        </Stack>
      ) : null}

      <Stack as="section" gap={4} aria-labelledby="search-heading">
        <Title as="h2" id="search-heading" size={4}>
          Search abstracts
        </Title>
        <Stack as={Form} method="get" role="search" aria-label="Search abstracts" gap={4}>
          <div className="meetings-search">
            <Field label="Author, title, or topic">
              <input id="q" name="q" type="search" defaultValue={q} className="cap-input" />
            </Field>
            <button type="submit" className="cap-btn" data-variant="primary">
              Search
            </button>
          </div>
          <details className="cap-disclosure" open={filtersOpen}>
            <summary>Narrow by level, format or meeting</summary>
            <div className="cap-disclosure-body">
              <div className="cap-grid">
                <LevelFormatFields level={level} format={format} />
                <Field label="Meeting">
                  <select id="meeting" name="meeting" defaultValue={meeting} className="cap-select">
                    <option value="">All meetings</option>
                    {meetings.map((m) => (
                      <option key={m.slug} value={m.slug}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            </div>
          </details>
        </Stack>

        {results ? (
          <Stack as="section" aria-labelledby="results-heading">
            <Title as="h3" id="results-heading" size={5}>
              {paging ? <SearchCount paging={paging} /> : null}
            </Title>
            {results.length === 0 ? (
              <Empty
                kind="no-match"
                title="No abstracts match. Try fewer words, or pick a different level, format or meeting."
                action={<Link to="/meetings">Clear the search and filters</Link>}
              />
            ) : (
              <Panel flush>
                <RowList label="Search results">
                  {results.map((result) => (
                    <Row
                      key={`${result.editionSlug}-${result.id}`}
                      href={`/meetings/${result.editionSlug}/abstracts/${result.id}`}
                      renderLink={routerRenderLink}
                      title={<RichText as="span" html={result.title} />}
                      detail={[
                        result.presentingAuthorName ?? "",
                        result.editionName,
                        result.topic ?? "",
                      ]
                        .filter((p) => p.length > 0)
                        .join(" · ")}
                    />
                  ))}
                </RowList>
              </Panel>
            )}
            {paging ? <SearchPager paging={paging} /> : null}
          </Stack>
        ) : null}
      </Stack>

      <Stack as="section" gap={5} aria-labelledby="past-heading">
        <Title as="h2" id="past-heading" size={4}>
          Past meetings
        </Title>
        {meetings.length === 0 ? (
          <Empty
            kind="nothing-yet"
            title="No past meetings are on record here yet."
            action={<Link to="/trail">See the meeting history</Link>}
          />
        ) : (
          decades.map((group) => (
            <Stack
              as="section"
              key={group.decade}
              gap={3}
              aria-labelledby={`decade-${group.decade}`}
            >
              <Title as="h3" id={`decade-${group.decade}`} size={5}>
                {`${group.decade}s`}
              </Title>
              <ul className="meeting-rows" aria-labelledby={`decade-${group.decade}`}>
                {group.meetings.map((m) => (
                  <li key={m.slug} className="meeting-row">
                    <strong className="meeting-row-name">{`${SEASON_LABELS[m.season]} ${m.year}`}</strong>
                    <span className="meeting-row-when">
                      {dateRange(m.meetingStartsAt, m.meetingEndsAt)}
                    </span>
                    <span className="meeting-row-where">{venueLine(m.venueName, m.city)}</span>
                    <span className="meeting-row-links">
                      {m.abstractCount > 0 ? (
                        <Link to={`/meetings/${m.slug}/abstracts`}>
                          {`${m.abstractCount} abstracts`}
                          <span className="cap-sr-only">{`, ${m.name}`}</span>
                        </Link>
                      ) : null}
                      {links[m.slug] ? (
                        <Link to={links[m.slug]!.href}>
                          {links[m.slug]!.label}
                          <span className="cap-sr-only">{`, ${m.name}`}</span>
                        </Link>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </Stack>
          ))
        )}
      </Stack>
    </Stack>
  );
}
