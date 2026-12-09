// Tags and alt text a model suggests for a library picture: site-api's mediaSuggester (Claude Haiku 5.5, straight at
// Anthropic with ANTHROPIC_API_KEY). Nothing here writes: a suggestion reaches the file only when an
// editor accepts it in Carrel, as an alt or a tags write. Only pictures an editor uploaded are sent, never a
// visitor's data, and only when an editor asks.

import { mediaSuggester } from "@dustinedwards/site-api";
import { d1FireStore } from "@dustinedwards/site-runtime/routine";
import { siteNames } from "../site-names.server";

/**
 * What the model suggests for one stored picture. Throws when the site has no ANTHROPIC_API_KEY. The prompt names the
 * organization as the settings hold it, so the suggester is built when asked, not when the module loads.
 */
export async function suggestFor(
  env: Env,
  picture: Parameters<ReturnType<typeof mediaSuggester<Env>>>[1],
  id?: string,
) {
  const { orgFullName, orgName, shortName } = await siteNames(env);
  const society = orgFullName || orgName || shortName;
  return mediaSuggester<Env>({
    app: "txasm",
    describe: `on the website of a scientific society${society ? `, the ${society}` : ""}`,
    // The last failed call, shown as /health's ai-alt-text warning (table ai_outcomes).
    outcomeKv: (e) => d1FireStore(e.DB, "ai_outcomes"),
  })(env, picture, id);
}
