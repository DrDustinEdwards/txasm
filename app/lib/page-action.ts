import { htmlToText } from "@drdustinedwards/site-helpers/text";

/**
 * The page's main action: a first paragraph that is one link and nothing else (the sponsor form) is shown as the
 * page's button, and the rest of the text follows it. A page that opens any other way has no button.
 */
export function leadingAction(html: string): {
  action: { href: string; label: string } | null;
  rest: string;
} {
  const m = /^\s*<p><a\s[^>]*?href="([^"]+)"[^>]*>([\s\S]*?)<\/a><\/p>/.exec(html);
  return m
    ? { action: { href: m[1], label: htmlToText(m[2]) }, rest: html.slice(m[0].length) }
    : { action: null, rest: html };
}
