import { applyHeaderSet, UPLOAD_HEADERS } from "@dustinedwards/site-runtime/headers";
import type { DocumentFileKind } from "./document-vocab";

// An uploaded SVG opened on its own would run its script, so an image gets UPLOAD_HEADERS (nosniff and a sandboxed
// load-nothing policy). A PDF is left as it is, because a sandbox breaks the browser's own viewer.
export function applyDocumentHeaders(headers: Headers, fileKind: DocumentFileKind | null): void {
  if (fileKind === "image") applyHeaderSet(headers, UPLOAD_HEADERS);
}

/** What a browser may keep of a document: a published one for five minutes, anything else (drafts, brand images) nothing. */
export function documentCacheControl(doc: {
  status: string;
  category: string;
}): string | undefined {
  return doc.status === "published" && doc.category !== "brand_image"
    ? "public, max-age=300"
    : undefined;
}
