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

// The branch's written histories and its newsletters (all of them past issues) are the published documents of category "other", oldest first, so they read in the
// order the branch lived them.
export async function loader({ context }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [rows, issues] = await Promise.all([
    da.documents.listByCategory("other"),
    da.documents.listByCategory("newsletter"),
  ]);
  const documents = rows
    .map((d) => ({ slug: d.slug, title: d.title, year: d.year, editor: d.editor }))
    .sort((a, b) => (a.year ?? 0) - (b.year ?? 0) || a.title.localeCompare(b.title));
  const newsletters = issues.map((d) => ({
    slug: d.slug,
    title: d.title,
    year: d.year,
    editor: d.editor,
  }));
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
