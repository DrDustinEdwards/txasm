import { Stack } from "capsomer/react/stack";
import "capsomer/row-list.css";
import { Text, Title } from "capsomer/react/text";
import { Form } from "react-router";
import { routerRenderLink } from "capsomer/react/link";
import { Row, RowList } from "capsomer/react/row-list";
import { Panel } from "capsomer/react/panel";
import { Link } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { Field } from "capsomer/react/field";
import { LevelFormatFields } from "~/components/level-format-fields";
import type { Route } from "./+types/meetings";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { SEASON_LABELS, type AbstractFormat, type AbstractLevel } from "~/lib/vocab";
import { pageHead } from "~/lib/site-meta";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { RichText } from "capsomer/react/trusted-html";
import { formatDate } from "capsomer/behavior/time";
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
  const [meetings, upcoming] = await Promise.all([
    da.editions.listPublic(),
    da.editions.listUpcoming(),
  ]);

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
    q,
    level,
    format,
    meeting,
    results: found?.results ?? null,
    paging: found ? searchPaging(url, found) : null,
  };
}

function venueLine(venueName: string | null, city: string | null): string {
  return [venueName, city]
    .map((p) => (p ? p.trim() : ""))
    .filter((p) => p.length > 0)
    .join(", ");
}

export default function Meetings({ loaderData }: Route.ComponentProps) {
  const { meetings, upcoming, q, level, format, meeting, results, paging } = loaderData;

  return (
    <Stack gap={7}>
      <Stack as="header" gap={4}>
        <Title as="h1" size={2}>
          Meetings
        </Title>
      </Stack>

      {upcoming.length > 0 ? (
        <Stack as="section" gap={4} aria-labelledby="upcoming-heading">
          <Title id="upcoming-heading" size={4}>
            Upcoming
          </Title>
          <Stack as="ul">
            {upcoming.map((m) => (
              <li key={m.slug}>
                <article className="cap-card">
                  <h2>{m.name}</h2>
                  <Text size="small" tone="muted">
                    {[
                      m.meetingStartsAt ? formatDate(m.meetingStartsAt, { style: "long" }) : "",
                      venueLine(m.venueName, m.city),
                    ]
                      .filter((p) => p && p.length > 0)
                      .join(" · ")}
                  </Text>
                  <Text as="footer" size="small" className="cap-cluster">
                    {m.registration === "open" ? (
                      <Link to={`/meetings/${m.slug}/register`}>
                        Register
                        {m.registrationClosesAt
                          ? ` by ${formatDate(m.registrationClosesAt, { style: "medium" })}`
                          : ""}
                      </Link>
                    ) : null}
                    {m.submission === "open" ? (
                      <Link to={`/submit/${m.slug}`}>
                        Submit an abstract
                        {m.submissionDeadline
                          ? ` by ${formatDate(m.submissionDeadline, { style: "medium" })}`
                          : ""}
                      </Link>
                    ) : null}
                  </Text>
                </article>
              </li>
            ))}
          </Stack>
        </Stack>
      ) : null}

      <Panel>
        <Stack as={Form} method="get" role="search" aria-label="Search abstracts">
          <Field label="Search abstracts">
            <input
              id="q"
              name="q"
              type="search"
              defaultValue={q}
              placeholder="Author, title, or topic"
              className="cap-input"
            />
          </Field>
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
          <button type="submit" className="cap-btn" data-variant="primary">
            Search
          </button>
        </Stack>
      </Panel>

      {results ? (
        <Stack as="section" aria-label="Search results">
          <Title size={5}>{paging ? <SearchCount paging={paging} /> : null}</Title>
          {results.length === 0 ? (
            <p className="cap-muted">No abstracts match.</p>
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

      <Stack as="section" aria-label="Meetings">
        {meetings.length === 0 ? (
          <Empty kind="nothing-yet" title="No meetings yet." />
        ) : (
          <Stack as="ul">
            {meetings.map((m) => {
              const venue = venueLine(m.venueName, m.city);
              return (
                <li key={m.slug}>
                  <article className="cap-card">
                    <h2>{m.name}</h2>
                    <Text size="small" tone="muted">
                      {[`${SEASON_LABELS[m.season]} ${m.year}`, venue]
                        .filter((p) => p.length > 0)
                        .join(" · ")}
                    </Text>
                    <Text as="footer" size="small" className="cap-cluster">
                      <Link to={`/meetings/${m.slug}/abstracts`}>
                        Abstracts ({m.abstractCount})
                      </Link>
                      <Link to={`/meetings/${m.slug}/program`}>Program</Link>
                    </Text>
                  </article>
                </li>
              );
            })}
          </Stack>
        )}
      </Stack>
    </Stack>
  );
}
