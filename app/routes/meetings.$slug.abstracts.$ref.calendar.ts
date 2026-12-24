// The abstract's slot on the published program as an .ics file: the Add to Calendar link on the abstract's page and on
// My Abstracts. Public once the meeting's abstracts are; until then only the person who submitted it gets their own.
// 404 until the program is out.
import type { Route } from "./+types/meetings.$slug.abstracts.$ref.calendar";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getActor, getDataAccess } from "~/lib/data-access";
import { abstractEvent, calendarFile } from "~/lib/calendar";
import { SITE_ORIGIN } from "~/lib/site-meta";
import { getSessionUser } from "~/lib/auth.server";

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const [page, slots] = await Promise.all([
    da.publicAbstracts.getOne(params.slug, params.ref),
    da.program.slotsFor([params.ref]),
  ]);
  const slot = slots.get(params.ref);
  if (!slot || slot.editionSlug !== params.slug) {
    throw new Response("Not found", { status: 404 });
  }
  let abstract: { title: string; code: string | null } | undefined = page?.abstract;
  if (!abstract) {
    const user = await getSessionUser(request);
    if (user) {
      const mine = await da.abstracts.listMineAll(await getActor(env, user));
      abstract = mine.find((a) => a.id === params.ref);
    }
  }
  if (!abstract) throw new Response("Not found", { status: 404 });
  const file = calendarFile(
    abstractEvent({
      abstractId: params.ref,
      title: abstract.title,
      slot,
      meeting: slot.meeting,
      origin: SITE_ORIGIN,
      path: page ? undefined : "/my/abstracts",
    }),
  );
  if (!file) throw new Response("Not found", { status: 404 });
  const name = (abstract.code ?? "abstract").replace(/[^A-Za-z0-9-]/g, "");
  return new Response(file, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name || "abstract"}.ics"`,
      "Cache-Control": page ? "public, max-age=300" : "private, no-store",
    },
  });
}
