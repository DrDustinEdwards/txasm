import type { Route } from "./+types/newsletters";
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
    path: "/newsletters",
    pageType: "CollectionPage",
    name: PAGES.newsletters.name,
    description: `Newsletters from the ${siteLabels(matches).full}.`,
  });
}

export async function loader({ context }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  const rows = await da.documents.listByCategory("newsletter");
  const documents = rows.map((d) => ({
    slug: d.slug,
    title: d.title,
    season: d.season,
    year: d.year,
    editor: d.editor,
  }));
  return { documents };
}

export default function Newsletters({ loaderData }: Route.ComponentProps) {
  return (
    <DocumentCollection
      title={PAGES.newsletters.name}
      sections={[
        {
          docs: loaderData.documents,
          basePath: "/newsletters",
          label: "Newsletter archive",
          empty: "No issues yet.",
        },
      ]}
    />
  );
}
