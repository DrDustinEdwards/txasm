import { env } from "cloudflare:workers";
import { getSessionUser } from "./auth.server";
import { getActor, getDataAccess, NotFoundError } from "./data-access";
import { VIEW_AS_LABELS } from "./view-as";
import { hasViewAsCookie } from "./view-as.server";

/** What the View As banner says on this request ("Viewing as Chair of Spring Meeting"), or null when it is off. */
export async function viewingAsLine(request: Request): Promise<string | null> {
  if (!hasViewAsCookie(request)) return null;
  const user = await getSessionUser(request);
  if (!user?.viewAs) return null;
  const { role, editionId } = user.viewAs;
  const label = `Viewing as ${VIEW_AS_LABELS[role]}`;
  if (role === "member") return label;
  const admin = await getActor(env, { id: user.id, email: user.email });
  const meeting = await getDataAccess(env)
    .editions.getById(admin, editionId)
    .catch((error: unknown) => {
      // A meeting removed since: the banner stays, so there is still a way out.
      if (error instanceof NotFoundError) return null;
      throw error;
    });
  return meeting ? `${label} of ${meeting.name}` : label;
}
