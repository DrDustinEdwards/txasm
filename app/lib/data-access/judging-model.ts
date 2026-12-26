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
 * The assignments that bring each entry up to `perEntry` judges, and leave the ones that exist alone. Every entry gets
 * its first judge before any gets a second. A new seat goes to the judge with the lightest load who can be reached: one
 * free to take the entry, or one who can take over another planned entry from a judge who is. So the work is as even as
 * the conflicts allow, and an entry is short only when no arrangement fills it. `most` caps what one judge holds, those
 * they already have included. Reviewers are spread over the submitted abstracts by the same plan (review-assign.ts).
 */
export function planAssignments(input: {
  entries: EntryFacts[];
  judges: JudgeFacts[];
  existing: { abstractId: string; judgeId: string }[];
  declared: Set<string>;
  perEntry: number;
  most?: number;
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
      input.judges
        .filter(
          (judge) =>
            !seated.get(entry.id)?.has(judge.userId) &&
            !input.declared.has(pairKey(entry.id, judge.userId)) &&
            conflictOf(judge, entry) === null,
        )
        .map((judge) => judge.userId),
    ]),
  );
  /** The entries planned for each judge: only these can move to another judge. */
  const planned = new Map(input.judges.map((j) => [j.userId, new Set<string>()]));

  const loadOf = (judge: string) => load.get(judge) ?? 0;

  /** Gives an entry one more judge, moving planned entries between judges where that is what it takes. */
  const seat = (entryId: string): boolean => {
    // Breadth first: each judge reached and the entry they would take, each entry reached and the judge it would leave.
    const takes = new Map<string, string>();
    const leaves = new Map<string, string | null>([[entryId, null]]);
    for (const id of leaves.keys()) {
      for (const judge of free.get(id) ?? []) {
        if (takes.has(judge) || planned.get(judge)!.has(id)) continue;
        takes.set(judge, id);
        for (const other of planned.get(judge)!) if (!leaves.has(other)) leaves.set(other, judge);
      }
    }
    let judge: string | null = null;
    for (const id of takes.keys()) if (judge === null || loadOf(id) < loadOf(judge)) judge = id;
    if (judge === null || loadOf(judge) >= (input.most ?? Infinity)) return false;
    load.set(judge, loadOf(judge) + 1);
    while (judge !== null) {
      const id: string = takes.get(judge)!;
      const from: string | null = leaves.get(id)!;
      planned.get(judge)!.add(id);
      if (from !== null) planned.get(from)!.delete(id);
      judge = from;
    }
    return true;
  };

  const seats = new Map(input.entries.map((e) => [e.id, seated.get(e.id)!.size]));
  for (let round = 1; round <= input.perEntry; round += 1) {
    for (const { id } of input.entries) {
      if (seats.get(id)! < round && seat(id)) seats.set(id, round);
    }
  }
  return input.judges.flatMap(({ userId }) =>
    [...planned.get(userId)!].map((abstractId) => ({ abstractId, judgeId: userId })),
  );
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
