import { goneResponse } from "@dustinedwards/site-runtime/url";
import { GONE } from "~/lib/site-meta";
import { legacyRedirectResponse } from "~/lib/legacy-redirects";
import type { Route } from "./+types/not-found";

// Every path no route matches: a 301 for an address from the old WordPress site (lib/legacy-redirects.ts), a 410 for a
// path on GONE, else a 404, drawn by the public layout's ErrorBoundary
// (routes/public.layout.tsx), so the header and footer stay.
export function loader({ request }: Route.LoaderArgs): never {
  const moved = legacyRedirectResponse(new URL(request.url).pathname);
  if (moved) throw moved;
  throw goneResponse(request, GONE) ?? new Response("Not found", { status: 404 });
}

// The loader always throws, so this component never renders; reusing one the Worker already holds keeps its size.
export { default } from "./home";
