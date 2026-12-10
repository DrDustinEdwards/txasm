// The badge tool's posted form, read once for both the page's Save and the PDF route, and a print assembled from it.
import { checkInQr } from "./check-in-qr.server";
import type { FacePerson } from "./badge-face";
import { badgeSheetById, cleanOffset, sheetsFor, perSheet, type BadgeSheet } from "./badge-sheets";
import { cleanChoice, selectBadges, type BadgeChoice, type BadgeRow } from "./badge-select";

/** The most blank badges one print adds, and the most sheets one PDF holds (a bigger meeting prints in parts). */
const MAX_BLANKS = 100;
export const MAX_SHEETS = 100;

export interface BadgeForm {
  intent: string;
  sheet: BadgeSheet;
  offset: { x: number; y: number };
  startSlot: number;
  blanks: number;
  cutLines: boolean;
  choice: BadgeChoice;
}

const whole = (value: FormDataEntryValue | null, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && String(value ?? "").trim() !== ""
    ? Math.max(min, Math.min(max, n))
    : fallback;
};

export function readBadgeForm(form: FormData): BadgeForm {
  const sheet = badgeSheetById(String(form.get("sheet") ?? ""));
  return {
    intent: String(form.get("intent") ?? ""),
    sheet,
    offset: { x: cleanOffset(form.get("offsetX")), y: cleanOffset(form.get("offsetY")) },
    startSlot: whole(form.get("startSlot"), 1, perSheet(sheet), 1),
    blanks: whole(form.get("blanks"), 0, MAX_BLANKS, 0),
    cutLines: form.get("cutLines") === "on",
    choice: cleanChoice({
      who: form.get("who"),
      ids: form.getAll("ids"),
      typeIds: form.getAll("typeIds"),
      since: form.get("since"),
    }),
  };
}

/** The badges the form asks for, from the meeting's list, and how many sheets they take. */
export function chosenFor(form: BadgeForm, rows: readonly BadgeRow[]) {
  const chosen = selectBadges(rows, form.choice);
  const total = chosen.length + form.blanks;
  return { chosen, total, sheets: sheetsFor(form.sheet, total, form.startSlot) };
}

/** Each chosen row as a badge face with its QR, then the blank badges. `codes` maps a registration to its check-in code. */
export function facesFor(
  origin: string,
  editionId: string,
  chosen: readonly BadgeRow[],
  blanks: number,
  codes: ReadonlyMap<string, string>,
): (FacePerson | null)[] {
  const people = chosen.map((row): FacePerson => {
    const code = codes.get(row.id);
    return {
      firstName: row.firstName,
      lastName: row.lastName,
      badgeName: row.badgeName,
      institution: row.institution,
      category: row.category,
      qr: code ? checkInQr(origin, editionId, code).modules : null,
    };
  });
  return [...people, ...Array<null>(blanks).fill(null)];
}
