import { MIN_JUDGES } from "./data-access/judging-model";

// Who judges what, for a meeting's chairs: each competition entry against each judge, so an entry short of judges and a
// judge with too much or too little work show at a glance. Pure, so the order and the words are tested without a page.

type EntryLike = {
  id: string;
  code: string | null;
  presenter: string;
  /** A chair's own entry shows no judges (another chair seats them), so it would look short: it is left out. */
  own: boolean;
  /** Its judges who count toward the minimum: a former judge does only once they scored it. */
  seats: number;
  judges: readonly { judgeId: string; scored: boolean }[];
};
type JudgeLike = { userId: string; name: string | null; email: string };

export type CoverageState = "scored" | "waiting";

interface CoverageRow {
  id: string;
  label: string;
  seated: number;
  /** How many more judges it needs to reach the minimum; 0 when it has enough. */
  needs: number;
  cells: Record<string, CoverageState>;
}

export interface Coverage {
  judges: { id: string; name: string }[];
  /** Fewest judges first, so the entries that need one lead; then by code. */
  rows: CoverageRow[];
  /** Entries left out because they are the viewing chair's own. */
  hiddenOwn: number;
  short: number;
}

export function judgeCoverage(
  entries: readonly EntryLike[],
  judges: readonly JudgeLike[],
): Coverage | null {
  const shown = entries.filter((e) => !e.own);
  if (shown.length === 0 || judges.length === 0) return null;
  const rows = shown
    .map((e): CoverageRow => {
      const label = [e.code, e.presenter].filter(Boolean).join(" ");
      return {
        id: e.id,
        label: label || "Untitled",
        seated: e.seats,
        needs: Math.max(0, MIN_JUDGES - e.seats),
        cells: Object.fromEntries(
          e.judges.map((j) => [j.judgeId, j.scored ? "scored" : "waiting"]),
        ),
      };
    })
    .sort((a, b) => a.seated - b.seated || a.label.localeCompare(b.label, "en", { numeric: true }));
  return {
    judges: judges
      .map((j) => ({ id: j.userId, name: j.name?.trim() || j.email }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    rows,
    hiddenOwn: entries.length - shown.length,
    short: rows.filter((r) => r.needs > 0).length,
  };
}
