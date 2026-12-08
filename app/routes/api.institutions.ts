import type { Route } from "./+types/api.institutions";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireActor } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";

// Type-ahead endpoint for the affiliation autocomplete on the submission form.
// Behind requireActor since it is part of authoring. Returns JSON search results.
export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const query = new URL(request.url).searchParams.get("q") ?? "";
  const results = await getDataAccess(env).institutions.search(actor, query);
  return Response.json({ results }, { headers: { "Cache-Control": "private, max-age=60" } });
}
