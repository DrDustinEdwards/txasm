// Server-only: make a chair's generated document (the abstract book, the program) as a PDF and keep its row true. Both
// run this: claim the document, render it with Browser Rendering, store the file, record it ready; a failure keeps the
// previous PDF when there is one, and a replaced file is deleted so storage does not grow with every run.
import { sha256Hex } from "@dustinedwards/site-runtime/encoding";
import { logEvent } from "@dustinedwards/site-runtime/log";
import type { Actor, DataAccess } from "./data-access";
import { PDF_MIME_TYPE, type DocumentCategory } from "./document-vocab";
import { paperPdf } from "./print-pdf.server";

/** `ready` is the new file; `kept-previous` and `failed` mean the new one was not made (the old one stands, if any). */
export type GeneratedPdf = "ready" | "kept-previous" | "failed";

type Render = (
  env: Env,
  html: string,
  options: { origin: string; what: string },
) => Promise<Uint8Array>;

export type GeneratePdfInput = {
  editionId: string;
  category: DocumentCategory;
  /** The start of the stored file's name: `editions/<meeting>/<stem>-<time>.pdf`. */
  stem: string;
  html: string;
  /** The site's own address: the document names Paged.js and its fonts by path. */
  origin: string;
  /** What is being made, in the words an error is logged with. */
  what: string;
  /** The name a download is saved under, worked out once the render has started. */
  fileName: () => string | Promise<string>;
  abstractCount?: number;
  /** The data the document is made from, kept with the file as a hash: madeFrom says whether it has changed since. */
  source?: unknown;
  /** Browser Rendering; a test gives its own. */
  render?: Render;
};

const hashOf = (source: unknown) => sha256Hex(JSON.stringify(source));

/** Whether the stored file was made from this data as it is now; a file kept before hashes were counts as not. */
export async function madeFrom(bucket: R2Bucket, r2Key: string | null, source: unknown) {
  const file = r2Key ? await bucket.head(r2Key) : null;
  return file?.customMetadata?.source === (await hashOf(source));
}

/** A step after the claim that must not be the thing that fails: its own failure is logged and the run goes on. */
async function bestEffort(what: string, run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run();
    return true;
  } catch (error) {
    logEvent("generated_pdf_step_failed", { what, error: String(error) }, { level: "error" });
    return false;
  }
}

/**
 * Claims the document (a second run while one is going, or a chair who may not, throws the data layer's refusal), then
 * renders and stores it. A failed render keeps the PDF made before, and a stored file the row no longer names is deleted.
 */
export async function generatePdf(
  env: Env,
  da: DataAccess,
  actor: Actor,
  input: GeneratePdfInput,
): Promise<GeneratedPdf> {
  const { editionId, category } = input;
  const prior = await da.documents.getGeneratedForEdition(actor, editionId, category);
  const claim = await da.documents.recordGenerating(actor, { editionId, category });
  try {
    const bytes = await (input.render ?? paperPdf)(env, input.html, {
      origin: input.origin,
      what: input.what,
    });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const r2Key = `editions/${editionId}/${input.stem}-${stamp}.pdf`;
    const fileName = await input.fileName();
    await env.BOOKS.put(r2Key, bytes, {
      httpMetadata: { contentType: PDF_MIME_TYPE },
      ...(input.source ? { customMetadata: { source: await hashOf(input.source) } } : {}),
    });
    try {
      await da.documents.recordReady(
        actor,
        claim.id,
        { r2Key, fileName, abstractCount: input.abstractCount },
        claim.claimedAt,
      );
    } catch (error) {
      await bestEffort("delete the unsaved file", () => env.BOOKS.delete(r2Key));
      throw error;
    }
    // The row names the new file now: the one before it is no one's.
    const replaced = prior?.r2Key;
    if (replaced && replaced !== r2Key) {
      await bestEffort("delete the replaced file", () => env.BOOKS.delete(replaced));
    }
    return "ready";
  } catch (error) {
    // The detail can name internal addresses, so it goes to the log and the chair gets a fixed message.
    logEvent(
      "generated_pdf_failed",
      { category, editionId, error: String(error) },
      { level: "error" },
    );
    // The row names the last file that was made, whatever became of the runs since: a run cut off leaves it generating.
    if (prior?.r2Key && prior.generatedAt) {
      const kept = prior;
      const restored = await bestEffort("keep the previous file", () =>
        da.documents.recordReady(
          actor,
          claim.id,
          {
            r2Key: kept.r2Key!,
            fileName: kept.fileName ?? "document.pdf",
            abstractCount: kept.abstractCount ?? undefined,
          },
          claim.claimedAt,
        ),
      );
      if (restored) return "kept-previous";
    }
    await bestEffort("mark the document failed", () =>
      da.documents.recordFailed(actor, claim.id, claim.claimedAt),
    );
    return "failed";
  }
}
