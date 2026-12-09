import { useRouteLoaderData } from "react-router";
import { type SiteLabels, siteLabelsOf } from "./site-meta";
import type { PlatformSettings } from "./data-access";

/** The site's names in a component, from the root loader's platform settings (the admin's Settings). */
export function useSiteLabels(): SiteLabels {
  return siteLabelsOf(useRouteLoaderData<{ settings?: PlatformSettings }>("root")?.settings);
}
