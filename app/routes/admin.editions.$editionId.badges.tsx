import type { Route } from "./+types/admin.editions.$editionId.badges";
import { requireRegistrationsEdition } from "~/lib/auth.server";
import { renderBadges } from "~/lib/badge-html";
import { printResponse } from "~/lib/print-pdf.server";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";

// The meeting's name badges as one PDF, eight to a sheet, for the chair.
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireRegistrationsEdition(request, params.editionId);
  const { env } = context.get(cloudflareContext);
  const badges = await da.checkIn.badges(actor, edition.id);
  if (badges.length === 0) throw new Response("No one has registered yet.", { status: 404 });
  return printResponse(
    request,
    env,
    renderBadges({ meeting: edition.name, badges }),
    `${edition.name} name badges`,
    "The name badges",
  );
}
