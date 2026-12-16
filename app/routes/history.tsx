// jscpd:ignore-start (a document series' route files are parallel: the newsletters' routes read the same way)
import type { Route } from "./+types/history";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { DocumentList } from "capsomer/react/document-archive";
import { Link, routerRenderLink } from "capsomer/react/link";
import { Stack } from "capsomer/react/stack";
import { DataTable } from "capsomer/react/table";
import { Text, Title } from "capsomer/react/text";
import "capsomer/table.css";
import { getDataAccess } from "~/lib/data-access";
import { documentListLinks } from "~/components/document-index";
import { MILESTONES, STORY } from "~/lib/branch-history";
import { historyGroup } from "~/lib/history-groups";
import { pageHead, siteLabels } from "~/lib/site-meta";
import { PAGES } from "~/lib/page-names";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";

export const links = documentListLinks;

export const headers = () => publicPageHeaders();

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: PAGES.history.path,
    pageType: "CollectionPage",
    name: PAGES.history.name,
    description: `How the ${siteLabels(matches).full} began and grew, a timeline, and its histories, newsletters and letterheads.`,
  });
}

// The branch's archive, newest first like every list of documents: written histories, one table of its newsletters
// (a row per year, Spring and Fall across), its letterheads, and last the newsletters other ASM branches sent it.
export async function loader({ context }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [rows, issues, meetings, trail] = await Promise.all([
    da.documents.listByCategory("other"),
    da.documents.listByCategory("newsletter"),
    da.editions.listPublic(),
    da.trail.getPage(),
  ]);
  const group = (name: ReturnType<typeof historyGroup>) =>
    rows
      .filter((d) => historyGroup(d.slug) === name)
      .map((d) => ({ slug: d.slug, title: d.title, year: d.year }));
  const years = new Map<number, { year: number; spring?: string; fall?: string }>();
  for (const d of issues) {
    if (d.year === null || d.season === null) continue;
    const row = years.get(d.year) ?? { year: d.year };
    row[d.season] = d.slug;
    years.set(d.year, row);
  }
  const meetingYears = meetings.map((m) => m.year);
  return {
    counts: {
      meetings: meetings.length,
      firstYear: meetingYears.length ? Math.min(...meetingYears) : null,
      lastYear: meetingYears.length ? Math.max(...meetingYears) : null,
      cities: trail.cities.length,
      abstracts: meetings.reduce((sum, m) => sum + m.abstractCount, 0),
    },
    histories: group("histories"),
    letterheads: group("letterheads"),
    branches: group("branches"),
    newsletters: [...years.values()].sort((a, b) => b.year - a.year),
  };
}

type IssueRow = Route.ComponentProps["loaderData"]["newsletters"][number];

const MILESTONE_COLUMNS = [
  { key: "year", header: "Year", cell: (row: (typeof MILESTONES)[number]) => row.year },
  { key: "text", header: "What happened", cell: (row: (typeof MILESTONES)[number]) => row.text },
  {
    key: "source",
    header: "Source",
    cell: (row: (typeof MILESTONES)[number]) => (
      <Link to={row.source.href}>{row.source.title}</Link>
    ),
  },
];

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

const issueCell = (row: IssueRow, season: "spring" | "fall") => {
  const slug = row[season];
  return slug ? (
    <Link
      to={`/newsletters/${slug}`}
    >{`${season === "spring" ? "Spring" : "Fall"} ${row.year}`}</Link>
  ) : (
    <span aria-label="No issue">—</span>
  );
};

const ISSUE_COLUMNS = [
  { key: "year", header: "Year", cell: (row: IssueRow) => row.year },
  { key: "spring", header: "Spring", cell: (row: IssueRow) => issueCell(row, "spring") },
  { key: "fall", header: "Fall", cell: (row: IssueRow) => issueCell(row, "fall") },
];

function Section({
  id,
  title,
  docs,
}: {
  id: string;
  title: string;
  docs: Route.ComponentProps["loaderData"]["histories"];
}) {
  if (docs.length === 0) return null;
  return (
    <Stack as="section" gap={3} aria-labelledby={id}>
      <Title as="h2" size={4} id={id}>
        {title}
      </Title>
      <DocumentList
        label={title}
        renderLink={routerRenderLink}
        docs={docs.map((d) => ({
          key: d.slug,
          title: d.title,
          href: `/history/${d.slug}`,
        }))}
      />
    </Stack>
  );
}

export default function History({ loaderData }: Route.ComponentProps) {
  const { histories, newsletters, letterheads, branches, counts } = loaderData;
  return (
    <Stack gap={7}>
      <Title as="h1" size={2}>
        {PAGES.history.name}
      </Title>
      {STORY.map((part) => (
        <Stack as="section" gap={3} key={part.id} aria-labelledby={part.id}>
          <Title as="h2" size={4} id={part.id}>
            {part.heading}
          </Title>
          {part.paragraphs.map((text) => (
            <Text key={text}>{text}</Text>
          ))}
          <Text>
            Source: <Link to={part.source.href}>{part.source.title}</Link>
          </Text>
        </Stack>
      ))}
      <Stack as="section" gap={3} aria-labelledby="record">
        <Title as="h2" size={4} id="record">
          The record on this site
        </Title>
        <Text>
          {`This site holds ${plural(counts.meetings, "meeting", "meetings")}${
            counts.firstYear !== null && counts.lastYear !== null
              ? `, from ${counts.firstYear} to ${counts.lastYear}`
              : ""
          }, in ${plural(counts.cities, "host city", "host cities")}, with ${plural(counts.abstracts, "accepted abstract", "accepted abstracts")}.`}
        </Text>
      </Stack>
      <Stack as="section" gap={3} aria-labelledby="timeline">
        <Title as="h2" size={4} id="timeline">
          Timeline
        </Title>
        <DataTable
          caption="Timeline of the Branch"
          captionHidden
          columns={MILESTONE_COLUMNS}
          rows={MILESTONES}
          rowKey={(row) => `${row.year}-${row.text.slice(0, 24)}`}
          empty={null}
        />
      </Stack>
      <Section id="histories" title="Histories" docs={histories} />
      {newsletters.length > 0 ? (
        <Stack as="section" gap={3} aria-labelledby="newsletters">
          <Title as="h2" size={4} id="newsletters">
            Newsletters
          </Title>
          <DataTable
            caption="Newsletters by year"
            captionHidden
            columns={ISSUE_COLUMNS}
            rows={newsletters}
            rowKey={(row) => String(row.year)}
            empty={null}
          />
        </Stack>
      ) : null}
      <Section id="letterheads" title="Letterheads" docs={letterheads} />
      <Section id="other-branches" title="Newsletters from other branches" docs={branches} />
    </Stack>
  );
}
// jscpd:ignore-end
