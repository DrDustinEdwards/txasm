import { PRIVATE_PAGE_HEADERS } from "@dustinedwards/site-runtime/edge-cache";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { pageTitle } from "./site-meta";

/**
 * The head of a page an emailed link opens: its URL holds the token, so it is private (no Web Analytics beacon,
 * site-runtime PRIVATE_PAGE_HEADERS) and never indexed.
 */
export const tokenPageHeaders = () => ({ ...PRIVATE_PAGE_HEADERS, "X-Robots-Tag": "noindex" });

export const tokenPageMeta =
  (title: string) =>
  ({ matches }: { matches: Parameters<typeof pageTitle>[0] }) =>
    privateMeta(pageTitle(matches, title));
