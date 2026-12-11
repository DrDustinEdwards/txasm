// The abstract's slot on the published program as an .ics file: the Add to Calendar link on the abstract's page and on
// My Abstracts. Public, like the program it is read from; 404 until the program is out.
import type { Route } from "./+types/meetings.$slug.abstracts.$ref.calendar";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { abstractEvent, calendarFile } from "~/lib/calendar";
import { SITE_ORIGIN } from "~/lib/site-meta";

export async function loader({ context, params }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [page, slots] = await Promise.all([
    da.publicAbstracts.getOne(params.slug, params.ref),
    da.program.slotsFor([params.ref]),
  ]);
  const slot = slots.get(params.ref);
  if (!page || !slot || slot.editionSlug !== params.slug) {
    throw new Response("Not found", { status: 404 });
  }
  const file = calendarFile(
    abstractEvent({
      abstractId: params.ref,
      title: page.abstract.title,
      slot,
      meeting: page.edition,
      origin: SITE_ORIGIN,
    }),
  );
  if (!file) throw new Response("Not found", { status: 404 });
  const name = (page.abstract.code ?? "abstract").replace(/[^A-Za-z0-9-]/g, "");
  return new Response(file, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name || "abstract"}.ics"`,
      "Cache-Control": "public, max-age=300",
    },
  });
}
