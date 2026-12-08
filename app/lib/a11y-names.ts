// Accessible names that must start with the control's visible words (WCAG 2.5.3 Label in Name), so "click Up" works
// for a voice user while a screen-reader user hears which row it acts on. (Repeated Remove and Edit buttons add the
// row's name as visually hidden text after the visible word instead.)

/** "Up: move Opening session earlier": the visible label first, then the action in words. */
export function moveName(label: "Up" | "Down", subject: string, when: "earlier" | "later"): string {
  return `${label}: move ${subject.replace(/\s+/g, " ").trim() || "this session"} ${when}`;
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  "#39": "'",
};

/**
 * A rich-text title (a little sanitized HTML: em, sup, sub) as plain words, for a visually hidden part of a link's
 * name. Light on purpose: the full rich-text reader would add its code to every route that names a row.
 */
export function plainTitle(html: string, fallback: string): string {
  const text = html
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, e: string) => ENTITIES[e] ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return text || fallback;
}
