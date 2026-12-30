import { redirect, type RouterContextProvider } from "react-router";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { logEvent } from "@dustinedwards/site-runtime/log";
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
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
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
      const { files } = await da.testMeetings.remove(actor, editionId);
      // The rows are gone; a stored file that cannot be deleted is logged and left, not a reason to fail.
      for (const file of files) {
        try {
          await (file.source === "generated" ? env.BOOKS : env.UPLOADS).delete(file.r2Key);
        } catch (error) {
          logEvent(
            "test_meeting_file_not_deleted",
            {
              editionId,
              r2Key: file.r2Key,
              reason: error instanceof Error ? error.message : String(error),
            },
            { level: "error" },
          );
        }
      }
      return redirect("/admin");
    }
    return { error: "Unknown action." };
  } catch (error) {
    return formError(error);
  }
}
