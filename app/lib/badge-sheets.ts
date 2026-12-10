// The name-badge insert sheets the meeting can print on, as data: where each insert sits on a US Letter sheet, in inches,
// numbered left to right and top to bottom. A new stock is a new entry here and nothing else, once its numbers come from the
// maker's own template (never from the product's marketed size, which is rounded: Avery 5390 is sold as 2-1/4 in x 3-1/2 in
// and cut at 2-7/32 in x 3-1/2 in).
//
// Where the numbers come from. Both stocks below were read on 2026-12-10 from Avery's own downloadable templates, two files each:
//   - Avery's PDF template (author Avery, producer Avery Products Corp.): the insert outlines, in PDF points (72 to the inch).
//   - Avery's Word template (.docx): the table's exact row heights, column widths and page margins, in twentieths of a point.
// They agree to within half a point (Word measures the table from the page margin less the cell padding, which is where its
// 0.5 pt comes from); the PDF's outlines are used. The files are public on Avery's template service:
//   5390  https://s3.amazonaws.com/avery.dpp.projects.s3uspdownloadables/US_en/Downloadables/pdf/U-0119-01.pdf
//         https://s3.amazonaws.com/avery.dpp.projects.s3uspdownloadables/US_en/Downloadables/docx/U-0119-01.docx
//   5392  https://s3.amazonaws.com/avery.dpp.projects.s3uspdownloadables/US_en/Downloadables/pdf/U-0114-01.pdf
//         https://s3.amazonaws.com/avery.dpp.projects.s3uspdownloadables/US_en/Downloadables/docx/U-0114-01.docx
// Avery 5390 (PDF outlines): eight rectangles 252 x 159.75 pt, at x = 54 and 306, y = 76.5, 236.25, 396 and 555.75; the Word
// template says the same (rows exactly 3195 twips = 159.75 pt, columns 5040 = 252 pt, top margin 1530 = 76.5 pt). So an insert
// is 3.5 in wide and 2.21875 in tall, with no gap; 0.75 in at each side and 1.0625 in above and below. (A second source,
// LibreOffice's label list, has 5390 at a 2.1667 in pitch from 1.1667 in down: older data for the 5383 kit, and not Avery's file.)
// Avery 5392 (PDF outlines): six rectangles 288 x 216 pt at x = 18 and 306, y = 72, 288 and 504; the Word template agrees
// (rows 4320 twips, columns 5760). So 4 in x 3 in, 0.25 in at each side and 1 in above and below.
// docs/badges.md keeps this record with the arithmetic.

/** One kind of badge-insert sheet on US Letter paper. All lengths are inches. */
export interface BadgeSheet {
  id: string;
  /** What the box says, and what the page calls the choice. */
  name: string;
  /** What the stock is, for the line under the choice. */
  description: string;
  /** One insert's width and height, as cut on the sheet. */
  insertWidth: number;
  insertHeight: number;
  columns: number;
  rows: number;
  /** The top-left corner of the first insert, from the sheet's top-left corner. */
  left: number;
  top: number;
  /** Space between inserts (none on these stocks: the inserts meet at perforations). */
  gapX: number;
  gapY: number;
}

export const BADGE_SHEETS: readonly BadgeSheet[] = [
  {
    id: "avery-5390",
    name: "Avery 5390",
    description: "Name badge inserts, 3-1/2 in wide and 2-7/32 in tall, eight to a sheet",
    insertWidth: 3.5,
    insertHeight: 2.21875,
    columns: 2,
    rows: 4,
    left: 0.75,
    top: 1.0625,
    gapX: 0,
    gapY: 0,
  },
  {
    id: "avery-5392",
    name: "Avery 5392",
    description: "Name badge inserts, 4 in wide and 3 in tall, six to a sheet",
    insertWidth: 4,
    insertHeight: 3,
    columns: 2,
    rows: 3,
    left: 0.25,
    top: 1,
    gapX: 0,
    gapY: 0,
  },
];

/** The stock a meeting uses until it chooses another: the one it has been printing on. */
export const DEFAULT_BADGE_SHEET_ID = "avery-5390";

/** US Letter, portrait, in inches. */
export const LETTER = { width: 8.5, height: 11 } as const;

/** The least a printed thing stays from an insert's edge, in inches: ink near the perforation is cut or lost. */
export const SAFE_MARGIN = 0.125;

/** The fine adjustment a printer may need, in hundredths of an inch, either way, for each direction. */
export const MAX_OFFSET = 50;

export function badgeSheetById(id: string | null | undefined): BadgeSheet {
  return BADGE_SHEETS.find((sheet) => sheet.id === id) ?? badgeSheetById(DEFAULT_BADGE_SHEET_ID);
}

export const isBadgeSheetId = (id: string) => BADGE_SHEETS.some((sheet) => sheet.id === id);

export const perSheet = (sheet: BadgeSheet) => sheet.columns * sheet.rows;

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Inches to the nearest hundred-thousandth, so the numbers in the CSS carry no floating-point tail. */
export const inch = (value: number) => Math.round(value * 100_000) / 100_000;

/** Where insert `slot` (1 for the top left, counting along each row) sits on the page, moved by the printer's fine adjustment. */
export function slotBox(
  sheet: BadgeSheet,
  slot: number,
  offset: { x: number; y: number } = { x: 0, y: 0 },
): Box {
  const index = slot - 1;
  const column = index % sheet.columns;
  const row = Math.floor(index / sheet.columns);
  return {
    left: inch(sheet.left + column * (sheet.insertWidth + sheet.gapX) + offset.x / 100),
    top: inch(sheet.top + row * (sheet.insertHeight + sheet.gapY) + offset.y / 100),
    width: sheet.insertWidth,
    height: sheet.insertHeight,
  };
}

/** How many sheets `count` badges take when the first sheet's first `startSlot - 1` inserts are already used. */
export function sheetsFor(sheet: BadgeSheet, count: number, startSlot: number): number {
  if (count <= 0) return 0;
  return Math.ceil((startSlot - 1 + count) / perSheet(sheet));
}

/** A fine adjustment as typed or posted: a whole number of hundredths within the limit, or zero. */
export function cleanOffset(value: unknown): number {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, n)) : 0;
}

/** Where a slot is on the sheet, in words, for a person who cannot see the diagram. */
export const slotName = (sheet: BadgeSheet, slot: number) =>
  `Slot ${slot}, row ${Math.floor((slot - 1) / sheet.columns) + 1}, column ${((slot - 1) % sheet.columns) + 1}`;

/** The first sheet's slots: `undefined` for the inserts already used, then each badge in turn. */
export function planSlots<T>(
  sheet: BadgeSheet,
  startSlot: number,
  badges: readonly T[],
): (T | undefined)[] {
  const slots: (T | undefined)[] = [...Array<undefined>(startSlot - 1), ...badges];
  return slots.slice(0, perSheet(sheet));
}
