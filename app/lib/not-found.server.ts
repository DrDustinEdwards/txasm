import { goneResponse } from "@dustinedwards/site-runtime/url";
import type { RouterContextProvider } from "react-router";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { GONE } from "./site-meta";
import { awardSlugOf, legacyRedirectResponse } from "./legacy-redirects";
import { getDataAccess } from "./data-access";

/**
 * What an address no page answers gets: a 301 for one from the old WordPress site (lib/legacy-redirects.ts), a 410 for
 * a path on GONE, else a 404. Thrown, for the not-found route and the one-segment route that hands others back.
 */
export async function throwNotFound(
  context: Readonly<RouterContextProvider>,
  request: Request,
): Promise<never> {
  const pathname = new URL(request.url).pathname;
  const moved = legacyRedirectResponse(pathname);
  // An old "*-award" address only moves when that award (or the name it was renamed from) exists, else it is a 404.
  const slug = awardSlugOf(pathname);
  if (moved && (!slug || (await awardExists(context, slug)))) throw moved;
  throw goneResponse(request, GONE) ?? new Response("Not found", { status: 404 });
}

async function awardExists(
  context: Readonly<RouterContextProvider>,
  slug: string,
): Promise<boolean> {
  const awards = getDataAccess(context.get(cloudflareContext).env).awards;
  return (
    (await awards.listAll()).some((a) => a.slug === slug) ||
    (await awards.renamedSlug(slug)) !== null
  );
}
