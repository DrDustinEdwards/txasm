// Server-only: make the published abstract book's PDF with Browser Rendering (generated-pdf.server.ts) and store it. It
// reaches env bindings (BROWSER, BOOKS), so it is not inside the data boundary, where books.publish freezes the codes.

import { capitalize } from "@drdustinedwards/site-helpers/text";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { renderArrangedBook } from "./book";
import { type Actor, type DataAccess, ValidationError } from "./data-access";
import { generatePdf } from "./generated-pdf.server";

export type BookPdfOutcome = "ready" | "kept-previous" | "pending";

/**
 * Makes the published book's PDF and delivers it through the document/R2 path. Browser Rendering is gated on the Workers
 * plan and can fail, so this reports `pending` instead of throwing: the book stays published and the chair makes the PDF
 * again. A failed render keeps the previous PDF downloadable.
 */
export async function makeBookPdf(
  env: Env,
  da: DataAccess,
  actor: Actor,
  editionId: string,
  origin: string,
): Promise<BookPdfOutcome> {
  const data = await da.books.renderData(actor, editionId);
  if (data.status !== "published") throw new ValidationError("Publish the book first.");

  try {
    const result = await generatePdf(env, da, actor, {
      editionId,
      category: "abstract_book",
      stem: "abstract-book",
      html: renderArrangedBook(data),
      origin,
      what: "the abstract book",
      abstractCount: data.entryCount,
      fileName: async () => {
        const { shortName, orgName } = await da.settings.get();
        return [
          shortName || orgName,
          capitalize(data.edition.season),
          data.edition.year,
          "Abstract Book.pdf",
        ]
          .filter(Boolean)
          .join(" ");
      },
    });
    return result === "ready" ? "ready" : result === "kept-previous" ? "kept-previous" : "pending";
  } catch (error) {
    // A concurrent generation holds the slot (a ValidationError). Anything else is logged.
    if (!(error instanceof ValidationError)) {
      logEvent("book_pdf_slot_failed", { error: String(error) }, { level: "error" });
    }
    return "pending";
  }
}
