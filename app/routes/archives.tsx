// jscpd:ignore-start (a document series' route files are parallel: the newsletters' routes read the same way)
import type { Route } from "./+types/archives";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { DocumentList } from "capsomer/react/document-archive";
import { Link, routerRenderLink } from "capsomer/react/link";
import { Stack } from "capsomer/react/stack";
import { DataTable } from "capsomer/react/table";
import { Title } from "capsomer/react/text";
import "capsomer/table.css";
import { getDataAccess } from "~/lib/data-access";
import { documentListLinks } from "~/components/document-index";
import { historyGroup } from "~/lib/history-groups";
import { pageHead, siteLabels } from "~/lib/site-meta";
import { PAGES } from "~/lib/page-names";
import { SEASON_LABELS } from "~/lib/vocab";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";

export const links = documentListLinks;

export const headers = () => publicPageHeaders();

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: PAGES.archives.path,
    pageType: "CollectionPage",
    name: PAGES.archives.name,
    description: `The ${siteLabels(matches).full}'s historic documents: histories, newsletters, letterheads, and newsletters from other branches.`,
  });
}

// The branch's archive, newest first like every list of documents: written histories, one table of its newsletters
// (a row per year, Spring and Fall across), its letterheads, and last the newsletters other ASM branches sent it.
export async function loader({ context }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [rows, issues] = await Promise.all([
    da.documents.listByCategory("other"),
    da.documents.listByCategory("newsletter"),
  ]);
  const group = (name: ReturnType<typeof historyGroup>) =>
    rows
      .filter((d) => historyGroup(d.slug) === name)
      .map((d) => ({ slug: d.slug, title: d.title, year: d.year }));
  const years = new Map<number, { year: number; spring: string[]; fall: string[] }>();
  for (const d of issues) {
    if (d.year === null || d.season === null) continue;
    const row = years.get(d.year) ?? { year: d.year, spring: [], fall: [] };
    row[d.season].push(d.slug);
    years.set(d.year, row);
  }
  return {
    histories: group("histories"),
    letterheads: group("letterheads"),
    branches: group("branches"),
    newsletters: [...years.values()].sort((a, b) => b.year - a.year),
  };
}

type IssueRow = Route.ComponentProps["loaderData"]["newsletters"][number];

// A season with two issues lists both, the second numbered.
const issueCell = (row: IssueRow, season: "spring" | "fall") =>
  row[season].length > 0 ? (
    <span className="cap-cluster">
      {row[season].map((slug, i) => (
        <Link key={slug} to={`/newsletters/${slug}`}>
          {`${SEASON_LABELS[season]} ${row.year}${i > 0 ? ` (${i + 1})` : ""}`}
        </Link>
      ))}
    </span>
  ) : (
    <>
      <span aria-hidden="true">—</span>
      <span className="cap-sr-only">No issue</span>
    </>
  );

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
          href: `/archives/${d.slug}`,
        }))}
      />
    </Stack>
  );
}

export default function History({ loaderData }: Route.ComponentProps) {
  const { histories, newsletters, letterheads, branches } = loaderData;
  return (
    <Stack gap={7}>
      <Title as="h1" size={2}>
        {PAGES.archives.name}
      </Title>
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
