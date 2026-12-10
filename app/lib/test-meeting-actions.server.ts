import { redirect, type RouterContextProvider } from "react-router";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { type Actor, getDataAccess } from "./data-access";
import { formError } from "./form.server";

/**
 * The Test Meeting section's actions on a meeting's settings page: mark it, make a new private link, delete it. Each is
 * checked again in the data layer (data-access/test-meetings.ts), which is where the rules are.
 */
export async function testMeetingAction(
  actor: Actor,
  editionId: string,
  intent: string,
  context: Readonly<RouterContextProvider>,
) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  try {
    if (intent === "test-mark") {
      await da.testMeetings.mark(actor, editionId);
      return { ok: "This is now a test meeting." };
    }
    if (intent === "test-renew") {
      await da.testMeetings.renewToken(actor, editionId);
      return { ok: "A new link is made. The old one no longer works." };
    }
    if (intent === "test-delete") {
      await da.testMeetings.remove(actor, editionId);
      return redirect("/admin");
    }
    return { error: "Unknown action." };
  } catch (error) {
    return formError(error);
  }
}
