import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import type { Route } from "./+types/newsletters";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { Empty } from "capsomer/react/empty";
import { DocumentDecades } from "~/components/document-decades";
import { pageHead } from "~/lib/site-meta";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import documentList from "~/styles/document-list.css?url";
import homeStyles from "~/styles/home-officers.css?url";

export const links: Route.LinksFunction = () => [
  { rel: "stylesheet", href: documentList },
  { rel: "stylesheet", href: homeStyles },
];

export const headers = () => publicPageHeaders();

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: "/newsletters",
    pageType: "CollectionPage",
    name: "Newsletters",
    description: "Newsletters from the Texas Branch of the American Society for Microbiology.",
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
  const { documents } = loaderData;

  return (
    <Stack gap={6}>
      <Stack as="header" gap={3}>
        <Title as="h1" size={2}>
          Newsletters
        </Title>
        <Text size="lead" tone="ink" className="cap-measure">
          Past issues of the branch newsletter, each a PDF to read in the browser or download.
          {documents.length > 0 ? ` ${documents.length} in the archive.` : ""}
        </Text>
      </Stack>

      {documents.length === 0 ? (
        <section aria-label="Newsletter archive">
          <Empty kind="nothing-yet" title="No issues yet." />
        </section>
      ) : (
        <section aria-label="Newsletter archive">
          <DocumentDecades docs={documents} basePath="/newsletters" />
        </section>
      )}
    </Stack>
  );
}
