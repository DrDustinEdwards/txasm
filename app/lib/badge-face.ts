// One name badge as a list of boxes in inches from the insert's top-left corner: the single design the PDF page
// (badge-html.ts) and the on-screen preview (components/badge-preview.tsx) both draw, so what the chair sees is what prints.
// Pure data and arithmetic, safe on both sides of the server boundary.
//
// The design follows conference-badge guidance that a name is read at arm's length (about a meter): the first name is the
// largest thing on the badge, the surname and institution are smaller, and the registration type is a small label. Type
// sizes below are in points on the 5390 insert and grow with larger inserts.
import { BRAND_NAVY } from "./brand";
import { LOGO_ASPECT } from "./badge-logo";
import { SAFE_MARGIN, inch, type BadgeSheet } from "./badge-sheets";

export interface FacePerson {
  firstName: string;
  lastName: string;
  /** What the person asked to be called on the badge; when given it is the one large line, as typed. */
  badgeName: string | null;
  institution: string | null;
  category: string;
  /** The check-in code's QR modules, or null for a badge with no code (a blank one, or the preview). */
  qr: boolean[][] | null;
}

type FaceBox = { x: number; y: number; w: number; h: number };
export type FaceElement =
  | (FaceBox & { kind: "rect"; fill: string })
  | (FaceBox & { kind: "logo" })
  | (FaceBox & { kind: "qr"; path: string; modules: number })
  | (FaceBox & {
      kind: "text";
      text: string;
      pt: number;
      weight: number;
      color: string;
      family: "serif" | "sans";
      align: "left" | "center" | "right";
      valign: "top" | "center" | "bottom";
      lines: number;
      upper?: boolean;
      pill?: boolean;
    });

export const NAVY = BRAND_NAVY;
const RED = "#a30e28";
const TEXT = "#1a1a1a";
const MUTED = "#595959";
const RULE = "#c9ced6";
const REFERENCE = { width: 3.5, height: 2.21875 };
const INSET = 0.15;

/** An em-fraction for one character of a semibold text face: deliberately generous, so a name is never wider than it is made. */
function charEm(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  if (ch === " ") return 0.27;
  if (code >= 0x2e80 || (code >= 0xac00 && code <= 0xd7af)) return 1.05; // CJK, kana, hangul, fullwidth
  if (code >= 0x0600 && code <= 0x06ff) return 0.62; // Arabic
  if (code >= 0x0900 && code <= 0x0dff) return 0.7; // Indic scripts
  if (code > 0x7f) return 0.66;
  if (/[A-Z]/.test(ch)) return 0.72;
  if (/[MW]/i.test(ch)) return 0.9;
  if (/[il.,'!|]/.test(ch)) return 0.36;
  return 0.58;
}

function widthIn(text: string, pt: number): number {
  let em = 0;
  for (const ch of text) em += charEm(ch);
  return (em * pt) / 72;
}

/** The lines a greedy wrap makes of `text` at `pt` in `width` inches; a word wider than the line is broken. */
export function linesNeeded(text: string, pt: number, width: number): number {
  let lines = 1;
  let used = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const w = widthIn(word, pt);
    const gap = used === 0 ? 0 : widthIn(" ", pt);
    if (used + gap + w <= width) {
      used += gap + w;
    } else if (w <= width) {
      lines += 1;
      used = w;
    } else {
      const extra = Math.ceil((used === 0 ? w : used + gap + w) / width) - 1;
      lines += used === 0 ? extra : Math.max(extra, 1);
      used = w % width || width;
    }
  }
  return lines;
}

/** The largest size in `steps` (largest first) at which `text` fits in `maxLines` lines, else the smallest, clamped. */
function fitSize(text: string, steps: readonly number[], width: number, maxLines: number) {
  for (const pt of steps) if (linesNeeded(text, pt, width) <= maxLines) return pt;
  return steps[steps.length - 1] ?? 12;
}

/** The QR code as one SVG path in module units (a rectangle per run of dark modules in a row). */
function qrPath(modules: boolean[][]): string {
  const parts: string[] = [];
  modules.forEach((row, y) => {
    for (let x = 0; x < row.length; x += 1) {
      if (!row[x]) continue;
      let end = x;
      while (row[end + 1]) end += 1;
      parts.push(`M${x} ${y}h${end - x + 1}v1h-${end - x + 1}z`);
      x = end;
    }
  });
  return parts.join("");
}

const FIRST_STEPS = [42, 38, 34, 30, 27, 24, 21, 18, 16, 14] as const;
const LAST_STEPS = [20, 18, 16, 14, 12] as const;
const CUSTOM_STEPS = [34, 30, 27, 24, 21, 18, 16, 14] as const;

/** The boxes of one badge on `sheet`'s insert. `blank` is a badge for writing on: no name, no code, a line to write on. */
export function layoutBadge(
  sheet: Pick<BadgeSheet, "insertWidth" | "insertHeight">,
  meeting: string,
  person: FacePerson | null,
): FaceElement[] {
  const s = Math.min(sheet.insertWidth / REFERENCE.width, sheet.insertHeight / REFERENCE.height);
  const left = inch(INSET * s);
  const top = inch(INSET * s);
  const iw = inch(sheet.insertWidth - 2 * left);
  const ih = inch(sheet.insertHeight - 2 * top);
  const els: FaceElement[] = [];

  // Header: the logo and the meeting's name, over a rule with a short red accent.
  const logoH = 0.17 * s;
  const logoW = logoH * LOGO_ASPECT;
  els.push({ kind: "logo", x: left, y: top, w: inch(logoW), h: inch(logoH) });
  els.push({
    kind: "text",
    x: inch(left + logoW + 0.1 * s),
    y: top,
    w: inch(iw - logoW - 0.1 * s),
    h: inch(logoH),
    text: meeting,
    pt: 7.5 * s,
    weight: 500,
    color: MUTED,
    family: "sans",
    align: "right",
    valign: "center",
    lines: 1,
  });
  const ruleY = inch(top + logoH + 0.07 * s);
  els.push({ kind: "rect", x: left, y: ruleY, w: iw, h: 0.01, fill: RULE });
  els.push({ kind: "rect", x: left, y: inch(ruleY - 0.01), w: inch(0.5 * s), h: 0.03, fill: RED });

  // The footer is a band the height of the code; the name has what is between.
  const footH = inch(0.62 * s);
  const footY = inch(top + ih - footH);
  const nameY = inch(ruleY + 0.06 * s);
  const nameH = inch(footY - nameY - 0.04 * s);

  if (!person) {
    els.push({ kind: "rect", x: left, y: inch(nameY + nameH * 0.62), w: iw, h: 0.01, fill: TEXT });
    return els;
  }

  // A line of text is as tall as its size times this, in the rules the PDF sets (textStyle).
  const lineIn = (pt: number, lines: number) => (pt * s * (lines > 1 ? 1.08 : 1.12) * lines) / 72;
  const fits = (steps: readonly number[], room: number, lines: number) => {
    const small = steps.filter((pt) => lineIn(pt, lines) <= room + 1e-9);
    return small.length > 0 ? small : steps.slice(-1);
  };

  const custom = person.badgeName?.trim() || "";
  if (custom) {
    const oneLine = fits(CUSTOM_STEPS, nameH, 1);
    const one = fitSize(custom, oneLine, iw / s, 1);
    const fitsOne = linesNeeded(custom, one, iw / s) <= 1;
    // Past one line at a readable size, two lines at a smaller one.
    const twoLines = fits(CUSTOM_STEPS.slice(2), nameH, 2);
    const pt = fitsOne ? one : fitSize(custom, twoLines, iw / s, 2);
    els.push(nameText(left, nameY, iw, nameH, custom, pt * s, fitsOne ? 1 : 2, NAVY));
  } else {
    const first = person.firstName.trim();
    const last = person.lastName.trim();
    const lPt = fitSize(last, LAST_STEPS, iw / s, 1);
    const lastH = inch(lineIn(lPt, 1));
    const firstH = inch(nameH - lastH);
    const fPt = fitSize(first, fits(FIRST_STEPS, firstH, 1), iw / s, 1);
    els.push(nameText(left, nameY, iw, firstH, first, fPt * s, 1, NAVY, "bottom"));
    els.push(nameText(left, inch(nameY + firstH), iw, lastH, last, lPt * s, 1, TEXT, "top", 400));
  }

  // Footer: institution over a registration-type label, the code at the right.
  const qrSize = person.qr ? footH : 0;
  const textW = inch(iw - (qrSize ? qrSize + 0.12 * s : 0));
  const pillH = inch(0.17 * s);
  if (person.institution?.trim()) {
    els.push({
      kind: "text",
      x: left,
      y: footY,
      w: textW,
      h: inch(footH - pillH - 0.05 * s),
      text: person.institution.trim(),
      pt: 10 * s,
      weight: 500,
      color: TEXT,
      family: "sans",
      align: "left",
      valign: "top",
      lines: 2,
    });
  }
  els.push({
    kind: "text",
    x: left,
    y: inch(footY + footH - pillH),
    w: inch(Math.min(textW, widthIn(person.category.toUpperCase(), 7 * s) * 1.12 + 0.2 * s)),
    h: pillH,
    text: person.category,
    pt: 7 * s,
    weight: 600,
    color: "#ffffff",
    family: "sans",
    align: "center",
    valign: "center",
    lines: 1,
    upper: true,
    pill: true,
  });
  if (person.qr) {
    els.push({
      kind: "qr",
      x: inch(left + iw - qrSize),
      y: footY,
      w: qrSize,
      h: qrSize,
      path: qrPath(person.qr),
      modules: person.qr.length,
    });
  }
  return els;
}

function nameText(
  x: number,
  y: number,
  w: number,
  h: number,
  text: string,
  pt: number,
  lines: number,
  color: string,
  valign: "top" | "center" | "bottom" = "center",
  weight = 600,
): FaceElement {
  return {
    kind: "text",
    x,
    y,
    w,
    h,
    text,
    pt: Math.round(pt * 10) / 10,
    weight,
    color,
    family: "serif",
    align: "center",
    valign,
    lines,
  };
}

/** The CSS for one element's box, as property/value pairs in inches and points: the PDF and the preview both read it. */
export function elementStyle(el: FaceElement): Record<string, string> {
  const box = {
    position: "absolute",
    left: `${el.x}in`,
    top: `${el.y}in`,
    width: `${el.w}in`,
    height: `${el.h}in`,
  };
  if (el.kind === "rect") return { ...box, background: el.fill };
  if (el.kind !== "text") return box;
  const justify = { left: "flex-start", center: "center", right: "flex-end" }[el.align];
  const align = { top: "flex-start", center: "center", bottom: "flex-end" }[el.valign];
  return {
    ...box,
    display: "flex",
    "justify-content": justify,
    "align-items": align,
    ...(el.pill ? { background: NAVY, "border-radius": "0.03in" } : {}),
  };
}

/** The CSS of the text inside a text element's box: size, color, the clamp to its lines and the cut off with an ellipsis. */
export function textStyle(el: Extract<FaceElement, { kind: "text" }>): Record<string, string> {
  return {
    "font-family":
      el.family === "serif"
        ? '"Source Serif 4", Georgia, "Noto Serif", "Noto Sans CJK SC", serif'
        : 'Inter, Arial, "Noto Sans", "Noto Sans CJK SC", sans-serif',
    "font-size": `${el.pt}pt`,
    "font-weight": String(el.weight),
    "line-height": el.lines > 1 ? "1.08" : "1.12",
    color: el.color,
    "text-align": el.align,
    "overflow-wrap": "anywhere",
    overflow: "hidden",
    "text-overflow": "ellipsis",
    display: "-webkit-box",
    "-webkit-box-orient": "vertical",
    "-webkit-line-clamp": String(el.lines),
    "max-width": "100%",
    ...(el.upper ? { "text-transform": "uppercase", "letter-spacing": "0.05em" } : {}),
    ...(el.pill ? { "white-space": "nowrap", display: "block", "line-height": "1" } : {}),
  };
}

/** Every box in `els` stays at least SAFE_MARGIN inside an insert of this size. */
export function insideSafeArea(
  sheet: Pick<BadgeSheet, "insertWidth" | "insertHeight">,
  els: readonly FaceElement[],
): boolean {
  return els.every(
    (el) =>
      el.x >= SAFE_MARGIN - 1e-9 &&
      el.y >= SAFE_MARGIN - 1e-9 &&
      el.x + el.w <= sheet.insertWidth - SAFE_MARGIN + 1e-9 &&
      el.y + el.h <= sheet.insertHeight - SAFE_MARGIN + 1e-9,
  );
}
