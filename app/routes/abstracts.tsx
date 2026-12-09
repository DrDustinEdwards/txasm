import { Stack } from "capsomer/react/stack";
import "capsomer/row-list.css";
import "capsomer/disclosure.css";
import "~/styles/meetings.css";
import { Title } from "capsomer/react/text";
import { Form } from "react-router";
import { routerRenderLink, Link } from "capsomer/react/link";
import { Row, RowList } from "capsomer/react/row-list";
import { Panel } from "capsomer/react/panel";
import { Empty } from "capsomer/react/empty";
import { Field } from "capsomer/react/field";
import { NativeSelect } from "capsomer/react/select-native";
import { RichText } from "capsomer/react/trusted-html";
import { LevelFormatFields } from "~/components/level-format-fields";
import { SearchCount, SearchPager, searchPaging } from "~/components/search-paging";
import type { Route } from "./+types/abstracts";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { getDataAccess } from "~/lib/data-access";
import type { AbstractFormat, AbstractLevel } from "~/lib/vocab";
import { pastMeetings } from "~/lib/meeting-archive.server";
import { pageHead, siteNameOf } from "~/lib/site-meta";

export const headers = () => publicPageHeaders();

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: "/abstracts",
    name: "Search Abstracts",
    description: `Search the accepted abstracts of the ${siteNameOf(matches)}'s meetings by author, title, or topic.`,
  });
}

/** The abstract search across every meeting on file: its own page, so the menu's two Past Meetings links go to two pages. */
export async function loader({ context, request }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  const url = new URL(request.url);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const level = url.searchParams.get("level")?.trim() ?? "";
  const format = url.searchParams.get("format")?.trim() ?? "";
  const meeting = url.searchParams.get("meeting")?.trim() ?? "";
  const pageParam = Number(url.searchParams.get("page"));
  const hasQuery = Boolean(q || level || format || meeting);
  const [archive, found] = await Promise.all([
    pastMeetings(da),
    hasQuery
      ? da.publicAbstracts.search(
          q,
          {
            level: (level || undefined) as AbstractLevel | undefined,
            format: (format || undefined) as AbstractFormat | undefined,
            meeting: meeting || undefined,
          },
          pageParam,
        )
      : null,
  ]);
  // The meeting choice: the meetings whose abstracts are on file.
  const meetings = archive
    .filter((m) => m.abstracts > 0)
    .map((m) => ({ slug: m.slug, name: m.label }));
  return {
    meetings,
    q,
    level,
    format,
    meeting,
    results: found?.results ?? null,
    paging: found ? searchPaging(url, found) : null,
  };
}

export default function Abstracts({ loaderData }: Route.ComponentProps) {
  const { meetings, q, level, format, meeting, results, paging } = loaderData;
  const filtersOpen = Boolean(level || format || meeting);
  return (
    <Stack as="section" gap={4} aria-labelledby="search-heading">
      <Title as="h1" id="search-heading" size={2}>
        Search Abstracts
      </Title>
      <Stack
        as={Form}
        method="get"
        action="/abstracts#results"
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
                <NativeSelect
                  id="meeting"
                  name="meeting"
                  defaultValue={meeting}
                  options={[
                    { value: "", label: "All meetings" },
                    ...meetings.map((m) => ({ value: m.slug, label: m.name })),
                  ]}
                />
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
              action={<Link to="/abstracts">Clear search</Link>}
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
}
