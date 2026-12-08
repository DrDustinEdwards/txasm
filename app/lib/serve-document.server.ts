import { logEvent } from "@dustinedwards/site-runtime/log";
import { ipKey } from "@dustinedwards/site-runtime/rate-limit";
import { attachmentResponse } from "@dustinedwards/site-runtime/r2-object";
import { forbidden, getSessionUser, requireChair } from "./auth.server";
import { ForbiddenError, NotFoundError, getActor, getDataAccess } from "./data-access";
import { applyDocumentHeaders, documentCacheControl } from "./document-headers";
import { readDocumentObject, withRange } from "./document-range";
import { overLimit, RATES, TOO_MANY } from "./rate-limits.server";
import { type DocumentCategory, extensionForMime, PDF_MIME_TYPE } from "./vocab";

// Stream a document's stored file from R2 for the inline viewer or a download.
// Gating lives in the data-access layer (published is public, draft/generated is
// chair/admin); this resolves the optional actor, picks the bucket by source
// (generated books live in BOOKS, uploaded files in UPLOADS), and returns a 404
// when the row, its key, or the object is missing. The Content-Type follows the
// stored MIME so images serve as images and PDFs as PDFs; only the
// Content-Disposition differs between inline and download.
export async function serveDocument(
  request: Request,
  env: Env,
  slug: string,
  disposition: "inline" | "attachment",
): Promise<Response> {
  // The first look at a document reaches the Worker and R2 (the edge cache leaves /documents out, below), so an address
  // that asks for them in a flood is stopped before it reads a row or an object.
  if (await overLimit(env, ipKey("document", request).key, RATES.document)) {
    throw new Response(TOO_MANY, { status: 429, headers: { "Retry-After": "60" } });
  }
  const user = await getSessionUser(request);
  const actor = user ? await getActor(env, user) : null;

  let doc;
  try {
    doc = await getDataAccess(env).documents.getForServe(actor, slug);
  } catch (error) {
    if (error instanceof NotFoundError) {
      throw new Response("Document not found.", { status: 404 });
    }
    if (error instanceof ForbiddenError) {
      throw forbidden(request, "document");
    }
    throw error;
  }

  if (!doc.r2Key) {
    throw new Response("No file for this document.", { status: 404 });
  }

  const bucket = doc.source === "generated" ? env.BOOKS : env.UPLOADS;
  const r2Key = doc.r2Key;
  const object = await readDocumentObject(bucket, r2Key, request);
  if (!object) {
    // A row names a file that is not in the bucket: the one 404 here that is a fault, not a bad address.
    logEvent("r2_object_missing", { key: r2Key, bucket: doc.source }, { level: "warn" });
    throw new Response("The document file is missing.", { status: 404 });
  }
  if (object instanceof Response) return object; // 416: the range is past the end

  const contentType = doc.mimeType || PDF_MIME_TYPE;
  // The fallback filename's extension matches the stored type.
  const defaultFileName = `${slug}.${extensionForMime(contentType)}`;
  // A published file is the same for everyone, so a browser keeps it for five minutes; a draft, a generated book
  // and anything else a chair opens stays no-store. workers/app.ts's cacheable() leaves /documents out of the edge
  // cache, so unpublishing needs no purge: the longest a copy lives is the browser's five minutes.
  const response = withRange(
    fileResponse(object, doc.fileName, defaultFileName, disposition, contentType, {
      cacheControl: documentCacheControl(doc),
    }),
    object,
    request,
  );

  applyDocumentHeaders(response.headers, doc.fileKind);

  return response;
}

// A stored R2 object as a file (a PDF download unless told otherwise), with site-runtime's Content-Disposition
// (an ASCII filename, and filename* for the rest) that falls back to defaultFileName.
function fileResponse(
  object: R2ObjectBody,
  fileName: string | null,
  defaultFileName: string,
  disposition: "inline" | "attachment" = "attachment",
  contentType: string = PDF_MIME_TYPE,
  { cacheControl }: { cacheControl?: string } = {},
): Response {
  const response = attachmentResponse(object.body, {
    filename: fileName?.trim() || defaultFileName,
    type: contentType,
    disposition,
    ...(cacheControl ? { cacheControl } : {}),
  });
  if (typeof object.size === "number") response.headers.set("Content-Length", String(object.size));
  if (object.httpEtag) response.headers.set("ETag", object.httpEtag);
  return response;
}

// A meeting's generated PDF (the abstract book or the program) for its chair, from the BOOKS bucket. `what` names it
// in the 404 text ("abstract book"); a missing or not-ready document is a 404.
export async function generatedPdfResponse(
  request: Request,
  env: Env,
  editionId: string,
  category: DocumentCategory,
  what: string,
  defaultFileName: string,
): Promise<Response> {
  const { actor } = await requireChair(request, editionId);
  const doc = await getDataAccess(env).documents.getGeneratedForEdition(actor, editionId, category);
  if (!doc || doc.genStatus !== "ready" || !doc.r2Key) {
    throw new Response(`No ${what} is ready for this meeting.`, { status: 404 });
  }
  const object = await env.BOOKS.get(doc.r2Key);
  if (!object) {
    logEvent("r2_object_missing", { key: doc.r2Key, bucket: "generated" }, { level: "warn" });
    throw new Response(`The ${what} file is missing.`, { status: 404 });
  }
  return fileResponse(object, doc.fileName, defaultFileName);
}
