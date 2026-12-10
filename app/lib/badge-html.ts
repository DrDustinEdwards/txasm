// A meeting's name badges as printable pages on a sheet of badge inserts (badge-sheets.ts). Each insert is placed by absolute
// position in inches from the sheet's corner, on a page that is exactly US Letter with no margin, so the PDF prints at true
// size when the printer is set to 100 percent (Actual Size). The design of one badge is badge-face.ts.
// No Paged.js here: it would only re-flow pages whose boxes are already fixed, and the render waits on the done mark,
// which the <html> element carries from the start.

import { escapeHtml } from "@dustinedwards/site-runtime/html";
import { PAGED_DONE_ATTRIBUTE } from "@dustinedwards/site-runtime/print-pdf";
import {
  elementStyle,
  layoutBadge,
  textStyle,
  NAVY,
  type FaceElement,
  type FacePerson,
} from "./badge-face";
import { LOGO_GROUPS, LOGO_VIEWBOX } from "./badge-logo";
import { LETTER, perSheet, slotBox, slotName, type BadgeSheet } from "./badge-sheets";
import { coverFontFaces } from "./cover";

/** A style attribute's value: the declarations, escaped for a double-quoted attribute (a font name is quoted). */
const styleText = (style: Record<string, string>) =>
  escapeHtml(
    Object.entries(style)
      .map(([name, value]) => `${name}:${value}`)
      .join(";"),
  );

const logoSvg = () =>
  `<svg viewBox="${LOGO_VIEWBOX}" width="100%" height="100%" aria-hidden="true">${LOGO_GROUPS.map(
    (group) =>
      `<g fill="${group.fill}"${group.transform ? ` transform="${group.transform}"` : ""}>${group.paths
        .map((d) => `<path d="${d}"/>`)
        .join("")}</g>`,
  ).join("")}</svg>`;

function elementHtml(el: FaceElement): string {
  if (el.kind === "rect") return `<div style="${styleText(elementStyle(el))}"></div>`;
  if (el.kind === "logo") return `<div style="${styleText(elementStyle(el))}">${logoSvg()}</div>`;
  if (el.kind === "qr") {
    return `<svg style="${styleText(elementStyle(el))}" viewBox="0 0 ${el.modules} ${el.modules}" shape-rendering="crispEdges" aria-hidden="true"><path d="${el.path}" fill="#000"/></svg>`;
  }
  return `<div style="${styleText(elementStyle(el))}"><span style="${styleText(textStyle(el))}">${escapeHtml(el.text)}</span></div>`;
}

export interface BadgePrint {
  meeting: string;
  sheet: BadgeSheet;
  /** The printer's fine adjustment, in hundredths of an inch. */
  offset: { x: number; y: number };
  /** The first insert on the first sheet to print on, from 1. */
  startSlot: number;
  /** One badge per insert in order; null is a blank badge. */
  badges: (FacePerson | null)[];
  /** Dashed outlines on the perforations, for a test on plain paper. */
  cutLines: boolean;
}

/** The sheets of a print: each sheet's slots with their badge (or none, for the slots a partly used sheet has spent). */
export function planSheets<T>(
  sheet: BadgeSheet,
  startSlot: number,
  badges: T[],
): (T | undefined)[][] {
  const size = perSheet(sheet);
  const slots: (T | undefined)[] = [...Array<undefined>(startSlot - 1), ...badges];
  const sheets: (T | undefined)[][] = [];
  for (let at = 0; at < slots.length; at += size) sheets.push(slots.slice(at, at + size));
  return sheets;
}

const CSS = `
  html, body { margin: 0; padding: 0; background: #fff; }
  .sheet { position: relative; width: ${LETTER.width}in; height: ${LETTER.height}in; overflow: hidden; break-after: page; }
  .sheet:last-child { break-after: auto; }
  .insert { position: absolute; overflow: hidden; box-sizing: border-box; }
  .cut .insert { border: 0.5pt dashed #8a8a8a; }
  .test .insert { border: 0.75pt solid #000; overflow: visible; }
  .slot-number { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font: 600 28pt Inter, Arial, sans-serif; color: #b7bcc6; }
  .slot-top { position: absolute; left: 0; right: 0; top: 0.04in; text-align: center; font: 500 7pt Inter, Arial, sans-serif; color: #595959; letter-spacing: 0.08em; }
  .test-note { position: absolute; left: 0.5in; right: 0.5in; top: 0.3in; font: 500 9pt/1.35 Inter, Arial, sans-serif; color: #1a1a1a; }
  .test-note strong { color: ${NAVY}; }
`;

function document_(title: string, sheets: string[], kind: "badges" | "cut" | "test"): string {
  return `<!doctype html>
<html lang="en" ${PAGED_DONE_ATTRIBUTE}="true">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
${coverFontFaces()}
* { box-sizing: border-box; }
@page { size: letter; margin: 0; }
${CSS}
</style>
</head>
<body class="${kind === "badges" ? "" : kind}">
${sheets.join("\n")}
</body>
</html>`;
}

/** The meeting's badges as one document, one `.sheet` per page. */
export function renderBadgeSheets(input: BadgePrint): string {
  const { sheet, offset } = input;
  const sheets = planSheets(sheet, input.startSlot, input.badges).map((slots) => {
    const inserts = slots
      .map((entry, index) => {
        if (entry === undefined) return "";
        const box = slotBox(sheet, index + 1, offset);
        const body = layoutBadge(sheet, input.meeting, entry).map(elementHtml).join("");
        return `<div class="insert" style="left:${box.left}in;top:${box.top}in;width:${box.width}in;height:${box.height}in">${body}</div>`;
      })
      .join("\n");
    return `<section class="sheet">${inserts}</section>`;
  });
  return document_(`${input.meeting} name badges`, sheets, input.cutLines ? "cut" : "badges");
}

/** One page that outlines every insert and numbers it, to hold against a real sheet before printing badges. */
export function renderTestSheet(input: {
  sheet: BadgeSheet;
  offset: { x: number; y: number };
}): string {
  const { sheet, offset } = input;
  const inserts = Array.from({ length: perSheet(sheet) }, (_, index) => {
    const box = slotBox(sheet, index + 1, offset);
    return `<div class="insert" style="left:${box.left}in;top:${box.top}in;width:${box.width}in;height:${box.height}in"><span class="slot-top">TOP</span><span class="slot-number" aria-label="${escapeHtml(slotName(sheet, index + 1))}">${index + 1}</span></div>`;
  }).join("\n");
  const note = `<div class="test-note"><strong>${escapeHtml(sheet.name)} test sheet.</strong> Print at 100 percent (Actual Size), not Fit to Page. Hold it against a real sheet in front of a light: every outline should sit on an insert.</div>`;
  return document_(
    `${sheet.name} test sheet`,
    [`<section class="sheet">${note}${inserts}</section>`],
    "test",
  );
}
