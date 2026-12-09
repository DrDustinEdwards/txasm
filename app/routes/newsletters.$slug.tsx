import type { Route } from "./+types/newsletters.$slug";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { ArchiveDocument } from "~/components/archive-document";
import { loadArchiveDocument } from "~/lib/document-nav";
import { pageHead, siteLabels } from "~/lib/site-meta";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import documentPage from "~/styles/document-page.css?url";

export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: documentPage }];

export const headers = () => publicPageHeaders();

export function meta({ matches, location, loaderData }: Route.MetaArgs) {
  const title = loaderData?.doc?.title ?? "Newsletter";
  return pageHead(matches, {
    path: location.pathname,
    name: title,
    description: `${title}, a newsletter of the ${siteLabels(matches).full}.`,
  });
}

// TODO (cutover redirects): confirm each newsletter slug matches the live path
// (for example /newsletters/fall-1991-newsletter) and add redirects for any that
// differ, so existing links and search results survive DNS cutover.
export async function loader({ context, params }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const { file, ...page } = await loadArchiveDocument(da.documents, "newsletter", params.slug);
  const object = file ? await (file.generated ? env.BOOKS : env.UPLOADS).head(file.key) : null;
  return { ...page, bytes: object?.size ?? null };
}

export default function NewsletterPage({ loaderData }: Route.ComponentProps) {
  return <ArchiveDocument {...loaderData} />;
}
