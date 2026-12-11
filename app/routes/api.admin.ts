// /api/admin: the admin API txasm Admin (mcp/) calls, POST {tool, args} or GET for the list, behind its own bearer
// (app/lib/admin-api.server.ts). Not under /admin, so Access does not stand in front of it: the bearer is the door.
import type { Route } from "./+types/api.admin";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { adminApiResponse } from "~/lib/admin-api.server";

export function loader({ request, context }: Route.LoaderArgs) {
  return adminApiResponse(request, context.get(cloudflareContext).env);
}

export function action({ request, context }: Route.ActionArgs) {
  return adminApiResponse(request, context.get(cloudflareContext).env);
}
