import { logEvent } from "@dustinedwards/site-runtime/log";
import { ipKey } from "@dustinedwards/site-runtime/rate-limit";
import { r2ObjectResponse } from "@dustinedwards/site-runtime/r2-object";
import { forbidden, getSessionUser, requireChair, withAccess } from "./auth.server";
import { ForbiddenError, NotFoundError, getActor, getDataAccess } from "./data-access";
import { applyDocumentHeaders, documentCacheControl } from "./document-headers";
import { overLimit, RATES, TOO_MANY } from "./rate-limits.server";
import { type DocumentCategory, extensionForMime, PDF_MIME_TYPE } from "./document-vocab";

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
    throw new Response(TOO_MANY, {
      status: 429,
      headers: { "Retry-After": "60" },
    });
  }
  const user = await getSessionUser(request);
  const actor = user ? await withAccess(request, await getActor(env, user)) : null;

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

  const contentType = doc.mimeType || PDF_MIME_TYPE;
  // A published file is the same for everyone, so a browser keeps it for five minutes; a draft, a generated book
  // and anything else a chair opens stays no-store. workers/app.ts's cacheable() leaves /documents out of the edge
  // cache, so unpublishing needs no purge: the longest a copy lives is the browser's five minutes.
  const response = await storedFile(request, doc.source === "generated" ? env.BOOKS : env.UPLOADS, {
    key: doc.r2Key,
    source: doc.source,
    // The fallback filename's extension matches the stored type.
    filename: doc.fileName?.trim() || `${slug}.${extensionForMime(contentType)}`,
    contentType,
    disposition,
    cacheControl: documentCacheControl(doc) ?? "no-store",
    notFound: "The document file is missing.",
  });
  applyDocumentHeaders(response.headers, doc.fileKind);
  // The download is the same bytes as the inline file, so Google lists it as a duplicate with no canonical (Search
  // Console, 2026-12-14). The inline address is the one to index; the download only serves a person who asked for it.
  if (disposition === "attachment") response.headers.set("X-Robots-Tag", "noindex");
  return response;
}

// A stored R2 object as the answer to the request, by site-runtime's r2ObjectResponse: HEAD, 304 for an ETag the
// caller holds, 206 for a byte range (a PDF viewer reads the pages it shows), 416 past the end. A row that names a
// file the bucket does not hold is the one 404 here that is a fault, so it is logged.
async function storedFile(
  request: Request,
  bucket: R2Bucket,
  file: {
    key: string;
    source: string;
    filename: string;
    contentType: string;
    disposition: "inline" | "attachment";
    cacheControl: string;
    notFound: string;
  },
): Promise<Response> {
  const { key, source, ...options } = file;
  const response = await r2ObjectResponse(request, bucket, key, options);
  if (response.status === 404) {
    logEvent("r2_object_missing", { key, bucket: source }, { level: "warn" });
  }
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
    throw new Response(`No ${what} is ready for this meeting.`, {
      status: 404,
    });
  }
  return storedFile(request, env.BOOKS, {
    key: doc.r2Key,
    source: "generated",
    filename: doc.fileName?.trim() || defaultFileName,
    contentType: PDF_MIME_TYPE,
    disposition: "attachment",
    cacheControl: "no-store",
    notFound: `The ${what} file is missing.`,
  });
}
