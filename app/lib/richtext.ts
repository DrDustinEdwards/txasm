// The abstract's inline formatting, the same in the title and the text: italic, superscript and subscript. Nothing else. The sanitizer is Capsomer's rich text field's
// (capsomer/behavior/rich-text-field), the same one the editor runs; the server runs it on every save, so client input
// is never trusted.

import { sanitizeRichText } from "capsomer/behavior/rich-text-field";

export const BODY_TAGS = ["em", "sup", "sub"] as const;

export const sanitizeTitle = (input: string): string => sanitizeRichText(input, BODY_TAGS);
export const sanitizeBody = (input: string): string => sanitizeRichText(input, BODY_TAGS);

/** More open tags than any real text nests. The sanitizer walks one call per level, so past its stack it fails. */
const MAX_DEPTH = 100;
const VOID_TAG = /^(br|hr|img|input|wbr|meta|link|area|base|col|embed|source|track)$/i;

/** True for markup nested deeper than MAX_DEPTH: what is typed is saved only when this is false. */
export function nestsTooDeep(input: string): boolean {
  let depth = 0;
  for (const [, closing, tag] of input.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)/g)) {
    if (VOID_TAG.test(tag)) continue;
    depth = closing ? Math.max(0, depth - 1) : depth + 1;
    if (depth > MAX_DEPTH) return true;
  }
  return false;
}
