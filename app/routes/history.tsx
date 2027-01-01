import type { Route } from "./+types/history";
import { Link } from "capsomer/react/link";
import { Stack } from "capsomer/react/stack";
import { DataTable } from "capsomer/react/table";
import { Text, Title } from "capsomer/react/text";
import "capsomer/table.css";
import { MILESTONES } from "~/lib/branch-history";
import { foundingYearOf, pageHead, siteLabels } from "~/lib/site-meta";
import { PAGES } from "~/lib/page-names";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";

export const headers = () => publicPageHeaders();

export function meta({ matches }: Route.MetaArgs) {
  const founded = foundingYearOf(matches);
  return pageHead(matches, {
    path: PAGES.history.path,
    pageType: "CollectionPage",
    name: PAGES.history.name,
    description: `The ${siteLabels(matches).full}${founded ? ` since ${founded}` : ""}, in dated moments.`,
  });
}

const COLUMNS = [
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

export default function History() {
  return (
    <Stack gap={5}>
      <Title as="h1" size={2}>
        {PAGES.history.name}
      </Title>
      <Text>
        The documents behind it are in the <Link to={PAGES.archives.path}>Archives</Link>.
      </Text>
      <DataTable
        caption="Timeline of the Branch"
        captionHidden
        columns={COLUMNS}
        rows={MILESTONES}
        rowKey={(row) => `${row.year}-${row.text.slice(0, 24)}`}
        empty={null}
      />
    </Stack>
  );
}
