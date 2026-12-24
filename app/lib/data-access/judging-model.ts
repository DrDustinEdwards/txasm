// The rules of student award judging that need no database: who may not judge what, how judges are spread over the
// entries, and how the scores rank.
import { plural } from "@drdustinedwards/site-helpers/text";
import { type AuthorLine, type Identity, institutionKey, isAuthorLine } from "./people-names";

export interface EntryFacts {
  id: string;
  submitterId: string;
  mentorEmail: string | null;
  authors: AuthorLine[];
  /** The institutions printed for the presenting author. */
  presenterInstitutions: string[];
}

export interface JudgeFacts {
  userId: string;
  identity: Identity;
  institutions: string[];
}

export type JudgeConflict = "author" | "mentor" | "institution";

export const JUDGE_CONFLICT_WORDS: Record<JudgeConflict | "declared", string> = {
  author: "is an author of this presentation",
  mentor: "is the presenter's mentor",
  institution: "is at the presenter's institution",
  declared: "declared a conflict with this presentation",
};

const JUDGE_CONFLICT_LABELS: Record<JudgeConflict, string> = {
  author: "Author",
  mentor: "Mentor",
  institution: "Same Institution",
};

// Words too common to tell one institution from another when they stand alone.
const GENERIC = new Set(
  "university college school institute center department texas state health science sciences medical medicine community system".split(
    " ",
  ),
);

/**
 * Whether two printed institutions (as institutionKey writes them) are the same place. One is the other with words
 * left off either end ("Texas State" and "Texas State University"; "Department of Biology, Baylor University" and
 * "Baylor University"), or one is the other's initials ("UNT" and "University of North Texas"). A lone common word
 * ("University") matches nothing, and two campuses that only share words ("University of Texas at Austin" and
 * "Texas A&M University") are different places.
 */
export function sameInstitution(a: string, b: string): boolean {
  if (a === b) return true;
  const [small, large] = a.length <= b.length ? [a, b] : [b, a];
  const words = small.split(" ");
  if (words.length === 1) {
    if (GENERIC.has(small)) return false;
    const initials = large
      .split(" ")
      .map((w) => w[0])
      .join("");
    if (small.length > 2 && small === initials) return true;
  } else if (words.every((w) => GENERIC.has(w))) {
    // "Texas State" is a place; "State University" is not.
    if (!large.startsWith(`${small} `)) return false;
  }
  return ` ${large} `.includes(` ${small} `);
}

/** Why this judge may not score this entry, or null when they may. */
export function conflictOf(judge: JudgeFacts, entry: EntryFacts): JudgeConflict | null {
  if (
    entry.submitterId === judge.userId ||
    entry.authors.some((line) => isAuthorLine(judge.identity, judge.userId, line))
  ) {
    return "author";
  }
  if (judge.identity.emails.has(entry.mentorEmail?.trim().toLowerCase() ?? "")) return "mentor";
  const theirs = entry.presenterInstitutions.map(institutionKey).filter(Boolean);
  const mine = judge.institutions.map(institutionKey).filter(Boolean);
  return mine.some((m) => theirs.some((t) => sameInstitution(m, t))) ? "institution" : null;
}

/** The conflict of a judge already on an entry, as the chair's pages flag it ("Mentor"); null when there is none. */
export function conflictLabel(judge: JudgeFacts | undefined, entry: EntryFacts): string | null {
  const reason = judge ? conflictOf(judge, entry) : null;
  return reason && JUDGE_CONFLICT_LABELS[reason];
}

export const pairKey = (abstractId: string, judgeId: string) => `${abstractId} ${judgeId}`;

/**
 * The assignments that bring each entry up to `perEntry` judges. The entry with the fewest judges free to take it is
 * filled first, and each seat goes to the free judge with the lightest load, so the work stays even. An entry with
 * too few free judges gets as many as there are.
 */
export function planAssignments(input: {
  entries: EntryFacts[];
  judges: JudgeFacts[];
  existing: { abstractId: string; judgeId: string }[];
  declared: Set<string>;
  perEntry: number;
}): { abstractId: string; judgeId: string }[] {
  const load = new Map(input.judges.map((j) => [j.userId, 0]));
  const seated = new Map(input.entries.map((e) => [e.id, new Set<string>()]));
  for (const a of input.existing) {
    if (load.has(a.judgeId)) load.set(a.judgeId, (load.get(a.judgeId) ?? 0) + 1);
    seated.get(a.abstractId)?.add(a.judgeId);
  }
  const free = new Map(
    input.entries.map((entry) => [
      entry.id,
      input.judges.filter(
        (judge) =>
          !seated.get(entry.id)?.has(judge.userId) &&
          !input.declared.has(pairKey(entry.id, judge.userId)) &&
          conflictOf(judge, entry) === null,
      ),
    ]),
  );
  const spare = (id: string) =>
    (free.get(id)?.length ?? 0) - (input.perEntry - (seated.get(id)?.size ?? 0));
  const plan: { abstractId: string; judgeId: string }[] = [];
  for (const entry of [...input.entries].sort((a, b) => spare(a.id) - spare(b.id))) {
    const need = input.perEntry - (seated.get(entry.id)?.size ?? 0);
    const pool = [...(free.get(entry.id) ?? [])];
    for (let seat = 0; seat < need && pool.length > 0; seat += 1) {
      pool.sort((a, b) => (load.get(a.userId) ?? 0) - (load.get(b.userId) ?? 0));
      const judge = pool.shift()!;
      load.set(judge.userId, (load.get(judge.userId) ?? 0) + 1);
      plan.push({ abstractId: entry.id, judgeId: judge.userId });
    }
  }
  return plan;
}

/** The mean of the judges' totals, to two decimals; null with no totals. */
export function meanOf(totals: number[]): number | null {
  if (totals.length === 0) return null;
  return Math.round((totals.reduce((sum, t) => sum + t, 0) / totals.length) * 100) / 100;
}

/**
 * Entries in rank order: highest mean first, entries with the same mean sharing a place (1, 1, 3), and entries nobody
 * has scored last with no place.
 */
export function rankEntries<T extends { totals: number[] }>(
  entries: T[],
): (T & { mean: number | null; rank: number | null })[] {
  const scored = entries
    .map((entry) => ({ ...entry, mean: meanOf(entry.totals) }))
    .sort((a, b) => (b.mean ?? -1) - (a.mean ?? -1));
  return scored.map((entry) => ({
    ...entry,
    rank: entry.mean === null ? null : scored.findIndex((other) => other.mean === entry.mean) + 1,
  }));
}

/** What a chair reads where their own entries are left out of the results. */
export const hiddenOwnNote = (n: number) =>
  `${plural(n, "presentation")} of yours or your students ${n === 1 ? "is" : "are"} not shown. The places still count ${n === 1 ? "it" : "them"}.`;

/** Fewer scored sheets than this and a result is flagged. */
export const MIN_JUDGES = 3;
