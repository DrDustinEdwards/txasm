import { applyHeaderSet, UPLOAD_HEADERS } from "@dustinedwards/site-runtime/headers";
import type { DocumentFileKind } from "./vocab";

// An uploaded SVG opened on its own would run its script, so an image gets UPLOAD_HEADERS (nosniff and a sandboxed
// load-nothing policy). A PDF is left as it is, because a sandbox breaks the browser's own viewer.
export function applyDocumentHeaders(headers: Headers, fileKind: DocumentFileKind | null): void {
  if (fileKind === "image") applyHeaderSet(headers, UPLOAD_HEADERS);
}
