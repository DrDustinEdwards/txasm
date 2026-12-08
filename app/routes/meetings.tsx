import { Stack } from "capsomer/react/stack";
import "capsomer/row-list.css";
import "capsomer/disclosure.css";
import "~/styles/meetings.css";
import { Title } from "capsomer/react/text";
import { Form } from "react-router";
import { routerRenderLink } from "capsomer/react/link";
import { Row, RowList } from "capsomer/react/row-list";
import { Panel } from "capsomer/react/panel";
import { Link } from "capsomer/react/link";
import { UpcomingBand } from "~/components/meeting-band";
import { coverSrc } from "~/lib/covers";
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
import { SearchCount, SearchPager, searchPaging } from "~/components/search-paging";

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

  // Every meeting the branch has a record of: those on file with their abstracts, then the years known only from a
  // scanned program. Newest first; in one year the fall meeting came after the spring one.
  const onFile = new Set(meetings.map((m) => m.slug));
  const archive = [
    ...meetings.map((m) => ({
      slug: m.slug,
      year: m.year,
      season: m.season,
      city: m.city,
      abstracts: m.abstractCount,
      program: links[m.slug] ?? null,
    })),
    ...programs
      .filter((d) => d.year !== null && d.season !== null)
      .map((d) => ({ slug: d.slug.replace(/-program$/, ""), year: d.year!, season: d.season! }))
      .filter((d) => !onFile.has(d.slug))
      .map((d) => ({ ...d, city: null, abstracts: 0, program: links[d.slug] ?? null })),
  ].sort((a, b) => b.year - a.year || (a.season === b.season ? 0 : a.season === "fall" ? -1 : 1));

  return {
    meetings,
    upcoming,
    archive,
    q,
    level,
    format,
    meeting,
    results: found?.results ?? null,
    paging: found ? searchPaging(url, found) : null,
  };
}

export default function Meetings({ loaderData }: Route.ComponentProps) {
  const { meetings, upcoming, archive, q, level, format, meeting, results, paging } = loaderData;
  const decades = groupByDecade(archive);
  const filtersOpen = Boolean(level || format || meeting);

  const searchSection = (
    <Stack as="section" gap={4} aria-labelledby="search-heading">
      <Title as="h2" id="search-heading" size={4}>
        Search abstracts
      </Title>
      <Stack
        as={Form}
        method="get"
        action="/meetings#results"
        role="search"
        aria-label="Search abstracts"
        gap={4}
      >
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
        <Stack as="section" id="results" aria-labelledby="results-heading">
          <Title as="h3" id="results-heading" size={5}>
            {paging ? <SearchCount paging={paging} /> : null}
          </Title>
          {results.length === 0 ? (
            <Empty
              kind="no-match"
              title="No abstracts match."
              action={<Link to="/meetings">Clear search</Link>}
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
  );

  const title = (
    <Title as="h1" size={2} className={upcoming.length > 0 ? "mb-lead" : undefined}>
      Meetings
    </Title>
  );

  return (
    <Stack gap={8}>
      {upcoming[0] ? <UpcomingBand meeting={upcoming[0]} lead={title} /> : title}

      {upcoming.length > 1 ? (
        <ul className="meetings-later">
          {upcoming.slice(1).map((m) => (
            <li key={m.slug}>
              <strong>{m.name}</strong>
              <span>
                {[dateRange(m.meetingStartsAt, m.meetingEndsAt), venueLine(m.venueName, m.city)]
                  .filter((p) => p.length > 0)
                  .join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {searchSection}

      <Stack as="section" gap={6} aria-labelledby="past-heading">
        <Title as="h2" id="past-heading" size={3}>
          Past meetings
        </Title>
        {archive.length === 0 ? (
          <Empty
            kind="nothing-yet"
            title="No past meetings."
            action={<Link to="/trail">Meeting history</Link>}
          />
        ) : (
          decades.map((group) => (
            <section
              key={group.decade}
              className="meetings-decade"
              aria-labelledby={`decade-${group.decade}`}
            >
              <h3 id={`decade-${group.decade}`} className="meetings-decade-name">
                {`${group.decade}s`}
              </h3>
              <ul className="meetings-covers">
                {group.meetings.map((m) => {
                  const label = `${SEASON_LABELS[m.season]} ${m.year}`;
                  const cover = coverSrc(m.slug);
                  const main =
                    m.abstracts > 0 ? `/meetings/${m.slug}/abstracts` : (m.program?.href ?? null);
                  const face = cover ? (
                    <img src={cover} alt="" width={480} height={640} loading="lazy" />
                  ) : (
                    <span className="meetings-cover-blank" aria-hidden="true">
                      <span>{SEASON_LABELS[m.season]}</span>
                      <span>{m.year}</span>
                    </span>
                  );
                  return (
                    <li key={m.slug} className="meetings-cover">
                      {main ? (
                        <a
                          href={main}
                          className="meetings-cover-face"
                          tabIndex={-1}
                          aria-hidden="true"
                        >
                          {face}
                        </a>
                      ) : (
                        <span className="meetings-cover-face">{face}</span>
                      )}
                      <strong>{label}</strong>
                      {m.city ? <span className="meetings-cover-city">{m.city}</span> : null}
                      <span className="meetings-cover-links">
                        {m.abstracts > 0 ? (
                          <Link to={`/meetings/${m.slug}/abstracts`}>
                            {`${m.abstracts} abstracts`}
                            <span className="cap-sr-only">{`, ${label}`}</span>
                          </Link>
                        ) : null}
                        {m.program ? (
                          <Link to={m.program.href}>
                            {m.program.label}
                            <span className="cap-sr-only">{`, ${label}`}</span>
                          </Link>
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
      </Stack>
    </Stack>
  );
}
