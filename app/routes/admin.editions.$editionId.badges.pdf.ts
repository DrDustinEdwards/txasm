import type { Route } from "./+types/admin.editions.$editionId.badges.pdf";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { readForm } from "@dustinedwards/site-runtime/body";
import { requireRegistrations } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { FORM_LIMIT } from "~/lib/form.server";
import { MAX_SHEETS, chosenFor, facesFor, readBadgeForm } from "~/lib/badge-print.server";
import { renderBadgeSheets, renderTestSheet } from "~/lib/badge-html";
import { TRUE_SIZE_PDF_OPTIONS, printResponse } from "~/lib/print-pdf.server";
import { TOO_MANY, RATES, overLimit } from "~/lib/rate-limits.server";
import { logEvent } from "@dustinedwards/site-runtime/log";

const refuse = (message: string, status = 400) =>
  new Response(message, { status, headers: { "Cache-Control": "private, no-store" } });

// The name badges (or a test sheet) as a PDF, from the badge tool's form. A POST because printing records who was printed.
// The stock and the printer's fine adjustment are remembered for the meeting; the badges downloaded are marked printed once
// the PDF is made, never before.
export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireRegistrations(request, params.editionId);
  const { env } = context.get(cloudflareContext);
  if (await overLimit(env, `badge-pdf:${actor.userId}`, RATES.badgePdf)) {
    return refuse(TOO_MANY, 429);
  }
  const da = getDataAccess(env);
  const edition = await da.editions.getById(actor, params.editionId);
  const form = readBadgeForm(await readForm(request, FORM_LIMIT));
  const origin = new URL(request.url).origin;
  await da.badges.saveSettings(actor, edition.id, {
    sheet: form.sheet.id,
    offsetX: form.offset.x,
    offsetY: form.offset.y,
  });

  if (form.intent === "test") {
    return printResponse(
      request,
      env,
      renderTestSheet({ sheet: form.sheet, offset: form.offset }),
      `${form.sheet.name} test sheet`,
      "The test sheet",
      TRUE_SIZE_PDF_OPTIONS,
    );
  }
  if (form.intent !== "badges") return refuse("Unknown action.");

  const { chosen, total, sheets } = chosenFor(form, await da.badges.list(actor, edition.id));
  if (total === 0) return refuse("No badges match that choice.");
  if (sheets > MAX_SHEETS) {
    return refuse(
      `That is ${sheets} sheets. Print at most ${MAX_SHEETS} at a time: choose fewer people.`,
    );
  }
  const codes = await da.badges.codes(
    actor,
    edition.id,
    chosen.map((row) => row.id),
  );
  const response = await printResponse(
    request,
    env,
    renderBadgeSheets({
      meeting: edition.name,
      sheet: form.sheet,
      offset: form.offset,
      startSlot: form.startSlot,
      badges: facesFor(origin, edition.id, chosen, form.blanks, codes),
      cutLines: form.cutLines,
    }),
    `${edition.name} name badges`,
    "The name badges",
    TRUE_SIZE_PDF_OPTIONS,
  );
  // The page's HTML, for checking the layout, prints nothing.
  if (new URL(request.url).searchParams.get("preview") === "1") return response;
  try {
    await da.badges.markPrinted(
      actor,
      edition.id,
      chosen.map((row) => row.id),
    );
  } catch (error) {
    // The PDF is made and goes to the chair; badges that stay unmarked only show as not yet printed.
    logEvent("badge_mark_failed", { error: String(error) }, { level: "error" });
  }
  return response;
}
