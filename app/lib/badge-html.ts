// A meeting's name badges as printable pages: eight to a US Letter sheet, in the order of the registration list. The badge
// name the person gave is the large line (their own name when they gave none), then their institution and what they
// registered as.

import { escapeHtml } from "@dustinedwards/site-runtime/html";
import { printPage } from "./print-page";
import { PAPER } from "./paper";

export interface BadgeRow {
  name: string;
  institution: string | null;
  category: string;
}

const CSS = `
  .sheet { break-after: page; display: grid; grid-template-columns: 4in 4in; grid-template-rows: repeat(4, 2.5in); justify-content: center; align-content: center; width: ${PAPER.width}; height: ${PAPER.height}; }
  .sheet:last-child { break-after: auto; }
  .badge { border: 0.5pt dashed #999; padding: 0.3in; display: flex; flex-direction: column; justify-content: center; text-align: center; overflow: hidden; }
  .badge-name { font-size: 26pt; font-weight: 600; line-height: 1.1; color: var(--brand-blue); overflow-wrap: anywhere; }
  .badge-line { margin-top: 6pt; font-family: Inter, Arial, sans-serif; font-size: 11pt; color: var(--text); }
  .badge-kind { margin-top: 4pt; font-family: Inter, Arial, sans-serif; font-size: 9.5pt; font-weight: 600; color: var(--text-muted); letter-spacing: 0.04em; text-transform: uppercase; }
`;

const PER_SHEET = 8;

export function renderBadges(input: { meeting: string; badges: BadgeRow[] }): string {
  const sheets: string[] = [];
  for (let at = 0; at < input.badges.length; at += PER_SHEET) {
    const cells = input.badges
      .slice(at, at + PER_SHEET)
      .map(
        (badge) => `<div class="badge">
  <div class="badge-name">${escapeHtml(badge.name)}</div>
  ${badge.institution ? `<div class="badge-line">${escapeHtml(badge.institution)}</div>` : ""}
  <div class="badge-kind">${escapeHtml(badge.category)}</div>
</div>`,
      )
      .join("\n");
    sheets.push(`<section class="sheet">${cells}</section>`);
  }
  return printPage({
    title: `${input.meeting} name badges`,
    css: CSS,
    body: sheets.join("\n"),
  });
}
