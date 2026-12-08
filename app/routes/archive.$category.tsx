import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Empty } from "capsomer/react/empty";
import type { Route } from "./+types/archive.$category";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { DocumentDecades } from "~/components/document-decades";
import { ARCHIVE_SEGMENTS, CATEGORY_PATHS } from "~/lib/document-nav";
import { pageHead } from "~/lib/site-meta";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import documentList from "~/styles/document-list.css?url";
import homeStyles from "~/styles/home-officers.css?url";

export const links: Route.LinksFunction = () => [
  { rel: "stylesheet", href: documentList },
  { rel: "stylesheet", href: homeStyles },
];

export const headers = () => publicPageHeaders();

export function meta({ matches, location, loaderData }: Route.MetaArgs) {
  const title = loaderData?.title ?? "Archive";
  return pageHead(matches, {
    path: location.pathname,
    pageType: "CollectionPage",
    name: title,
    description: `${title} from past Texas Branch ASM meetings, each a PDF to read in the browser or download.`,
  });
}

export async function loader({ context, params }: Route.LoaderArgs) {
  const category = ARCHIVE_SEGMENTS[params.category];
  if (!category) {
    throw new Response("Archive not found.", { status: 404 });
  }
  const config = CATEGORY_PATHS[category];
  const da = getDataAccess(context.get(cloudflareContext).env);
  const rows = await da.documents.listByCategory(category);
  const documents = rows.map((d) => ({
    slug: d.slug,
    title: d.title,
    season: d.season,
    year: d.year,
    editor: d.editor,
  }));
  return {
    title: config?.title ?? "Archive",
    basePath: config?.basePath ?? `/archive/${params.category}`,
    documents,
  };
}

const ABOUT: Record<string, string> = {
  "Abstract books":
    "The abstract book of each past meeting, a PDF to read in the browser or download.",
  Programs: "The program of each past meeting, a PDF to read in the browser or download.",
};

export default function ArchiveCategory({ loaderData }: Route.ComponentProps) {
  const { title, basePath, documents } = loaderData;
  const about = ABOUT[title];

  return (
    <Stack gap={6}>
      <Stack as="header" gap={3}>
        <Title as="h1" size={2}>
          {title}
        </Title>
        <Text size="lead" tone="ink" className="cap-measure">
          {about ? `${about} ` : ""}
          {documents.length} {documents.length === 1 ? "document" : "documents"} in the archive.
        </Text>
      </Stack>

      <section aria-label={title}>
        {documents.length === 0 ? (
          <Empty kind="nothing-yet" title="No documents yet." />
        ) : (
          <DocumentDecades docs={documents} basePath={basePath} />
        )}
      </section>
    </Stack>
  );
}
