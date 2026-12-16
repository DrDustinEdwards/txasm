import type { RouterContextProvider } from "react-router";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "./data-access";
import { loadArchiveDocument } from "./document-nav";
import type { DocumentCategory } from "./document-vocab";

/** The loader of a series' document page (a newsletter, a history): the document, its place in the series, its file's size. */
export async function loadDocumentPage(
  context: Readonly<RouterContextProvider>,
  category: DocumentCategory,
  slug: string,
  inSeries?: (slug: string) => boolean,
) {
  const { env } = context.get(cloudflareContext);
  const { file, ...page } = await loadArchiveDocument(
    getDataAccess(env).documents,
    category,
    slug,
    inSeries,
  );
  const object = file ? await (file.generated ? env.BOOKS : env.UPLOADS).head(file.key) : null;
  return { ...page, bytes: object?.size ?? null };
}
