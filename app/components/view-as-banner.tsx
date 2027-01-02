import { useRouteLoaderData } from "react-router";
import type { loader as rootLoader } from "~/root";
import { VIEW_AS_PATH } from "~/lib/view-as";

/** The notice and Exit button on every page while an admin is viewing as a role. Plain markup and a plain form, so it
 * works on the public pages, which send no script. */
export function ViewAsBanner() {
  const line = useRouteLoaderData<typeof rootLoader>("root")?.viewingAs;
  if (!line) return null;
  return (
    <div className="cap-page" data-view-as>
      <div className="cap-banner" data-tone="warn" role="status">
        <p className="cap-banner-text">{line}</p>
        <form method="post" action={VIEW_AS_PATH} className="cap-banner-actions">
          <input type="hidden" name="intent" value="exit" />
          <button type="submit" className="cap-btn" data-size="sm">
            Exit
          </button>
        </form>
      </div>
    </div>
  );
}
