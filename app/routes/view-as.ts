import { redirect } from "react-router";
import { readForm } from "@dustinedwards/site-runtime/body";
import type { Route } from "./+types/view-as";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { forbidden, readSession, requireAdminAccess, requireUser } from "~/lib/auth.server";
import { getActor, getDataAccess, isAdminAddress, orNotFound } from "~/lib/data-access";
import { FORM_LIMIT } from "~/lib/form.server";
import { VIEW_AS_ROLES, type ViewAsRole } from "~/lib/view-as";
import { clearViewAsCookie, viewAsCookie } from "~/lib/view-as.server";

// Starts and ends View As (the account menu's rows and the banner's Exit). Starting is an admin's alone, through Access;
// Exit only drops the caller's own cookie.
const LANDING: Record<ViewAsRole, (editionId: string) => string> = {
  chair: (editionId) => `/admin/editions/${editionId}`,
  reviewer: () => "/review",
  judge: () => "/judging",
  member: () => "/",
};

export function loader() {
  return redirect("/");
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext);
  const form = await readForm(request, FORM_LIMIT);
  const user = await requireUser(request);
  if (form.get("intent") === "exit") {
    const back = user.viewAs ? `/admin/editions/${user.viewAs.editionId}` : "/admin";
    return redirect(back, { headers: { "Set-Cookie": clearViewAsCookie } });
  }
  const role = VIEW_AS_ROLES.find((known) => known === form.get("role"));
  const editionId = String(form.get("editionId") ?? "");
  if (!role || !editionId) throw new Response("Bad request", { status: 400 });
  const session = await readSession(request);
  if (!session || !isAdminAddress(env, user.email)) throw forbidden(request, "admin");
  await requireAdminAccess(request);
  const admin = await getActor(env, { id: user.id, email: user.email });
  await orNotFound(getDataAccess(env).editions.getById(admin, editionId));
  const cookie = await viewAsCookie(env, session.session.id, { role, editionId });
  return redirect(LANDING[role](editionId), { headers: { "Set-Cookie": cookie } });
}
