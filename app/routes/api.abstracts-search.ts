import type { Route } from "./+types/api.abstracts-search";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import type { AbstractFormat, AbstractLevel } from "~/lib/vocab";

// Public JSON search endpoint over accepted abstracts of public-stage editions.
// Every value goes to the parameterized data-access search, which also validates
// the level and format against the vocabularies. The meetings page uses the same
// data-access call for its no-JS server render; this is the JSON equivalent. It
// answers one page of 50 (`page`, 1-based) with the total, and wants a query or a
// filter: an empty search would only list everything.
export async function loader({ request, context }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  const filters = {
    level: (url.searchParams.get("level") || undefined) as AbstractLevel | undefined,
    format: (url.searchParams.get("format") || undefined) as AbstractFormat | undefined,
    meeting: url.searchParams.get("meeting") || undefined,
  };
  if (!q.trim() && !filters.level && !filters.format && !filters.meeting) {
    return Response.json({ error: "Give q, level, format or meeting." }, { status: 400 });
  }
  const da = getDataAccess(context.get(cloudflareContext).env);
  const found = await da.publicAbstracts.search(q, filters, Number(url.searchParams.get("page")));
  return Response.json(found, { headers: { "Cache-Control": "public, max-age=60" } });
}
