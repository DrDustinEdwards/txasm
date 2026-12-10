// Server-only: render the arranged abstract book HTML to a PDF with Browser
// Rendering (generated-pdf.server.ts), and the publish orchestration that produces and stores
// it. It reaches env bindings (BROWSER, BOOKS) and drives the data-access layer,
// which is why the publish orchestration lives here in a *.server module and not
// inside the data boundary (books.publish has no env and only freezes codes +
// stores the HTML).

import { capitalize } from "@drdustinedwards/site-helpers/text";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { renderArrangedBook } from "./book";
import { type Actor, type DataAccess, ValidationError } from "./data-access";
import { generatePdf } from "./generated-pdf.server";

export type PublishPdfOutcome = "ready" | "kept-previous" | "pending";

// Publish a book: freeze its codes and store the arranged HTML (always, through
// the data boundary), then best-effort produce the arranged PDF and deliver it
// through the existing document/R2 path. Browser Rendering is gated on the
// Workers plan, so the PDF is never allowed to fail the publish: if it cannot
// render, the frozen HTML stands and the PDF is reported pending. A failed
// re-render keeps the previously ready PDF downloadable.
export async function publishArrangedBook(
  env: Env,
  da: DataAccess,
  actor: Actor,
  editionId: string,
  origin: string,
): Promise<PublishPdfOutcome> {
  const data = await da.books.renderData(actor, editionId);
  const html = renderArrangedBook(data);
  await da.books.publish(actor, editionId, html);

  try {
    const result = await generatePdf(env, da, actor, {
      editionId,
      category: "abstract_book",
      stem: "abstract-book",
      html,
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
    // A concurrent generation holds the slot (a ValidationError); the HTML is already frozen. Anything else is logged.
    if (!(error instanceof ValidationError)) {
      logEvent("book_pdf_slot_failed", { error: String(error) }, { level: "error" });
    }
    return "pending";
  }
}
