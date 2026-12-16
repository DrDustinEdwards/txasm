// jscpd:ignore-start (a document series' route files are parallel: the newsletters' routes read the same way)
import type { Route } from "./+types/history";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { DocumentCollection, documentListLinks } from "~/components/document-index";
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
    description: `Histories and past newsletters of the ${siteLabels(matches).full}.`,
  });
}

// The branch's written histories (published documents of category "other") and its newsletters, all past issues. Both
// lists keep the data layer's order, newest first, like every list of documents.
export async function loader({ context }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [rows, issues] = await Promise.all([
    da.documents.listByCategory("other"),
    da.documents.listByCategory("newsletter"),
  ]);
  const brief = (d: (typeof rows)[number]) => ({
    slug: d.slug,
    title: d.title,
    year: d.year,
    editor: d.editor,
  });
  const documents = rows.map(brief);
  const newsletters = issues.map(brief);
  return { documents, newsletters };
}

export default function History({ loaderData }: Route.ComponentProps) {
  return (
    <DocumentCollection
      title={PAGES.history.name}
      sections={[
        {
          heading: "Histories and letterheads",
          docs: loaderData.documents,
          basePath: "/history",
          label: "Branch histories",
          empty: "No histories yet.",
        },
        {
          heading: "Newsletters",
          docs: loaderData.newsletters,
          basePath: "/newsletters",
          label: "Newsletter archive",
          empty: "No issues yet.",
        },
      ]}
    />
  );
}
// jscpd:ignore-end
