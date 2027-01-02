import type { Route } from "./+types/admin.editions.$editionId.roles.people";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireRoleGiver } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";

// The Roles page's person search (roles.findPeople). Addresses, so for a role giver only and never stored.
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireRoleGiver(request, params.editionId);
  const { env } = context.get(cloudflareContext);
  const query = new URL(request.url).searchParams.get("q") ?? "";
  const results = await getDataAccess(env).roles.findPeople(actor, params.editionId, query);
  return Response.json({ results }, { headers: { "Cache-Control": "private, no-store" } });
}
