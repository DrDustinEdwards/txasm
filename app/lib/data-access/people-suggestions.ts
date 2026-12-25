// What the matching of printed names to people leaves for a person to decide (people-match.ts), as a list an admin
// reads: the names at institutions that do not fit, and the pairs that differ by a middle name or one letter.
import { distance } from "./people-names";

/** What a suggestion needs of a printed name: its spelling and comparable name, and its institution both ways. */
interface Printed {
  name: string;
  key: string;
  institution: string;
  /** The institution as printed. */
  printedInstitution: string;
}

export interface NameSuggestion {
  /** Why these are offered together. */
  reason:
    | "different institutions"
    | "no institution"
    | "middle name or initial"
    | "near spelling"
    | "several names in one field";
  names: string[];
  /** As printed, one spelling of each. */
  institutions: string[];
}

export const mostCommon = (values: string[]) => {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return (
    [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? ""
  );
};

/** Each institution once, in the spelling printed most. */
function schoolsOf(rows: Printed[]): string[] {
  const spellings = new Map<string, string[]>();
  for (const { institution, printedInstitution } of rows) {
    if (institution) {
      spellings.set(institution, [...(spellings.get(institution) ?? []), printedInstitution]);
    }
  }
  return [...spellings.values()].map(mostCommon);
}

// The groups the rule could not decide, then (for the small officer and award pool only) pairs of names that differ by
// a middle name or one letter. The pair scan is quadratic, so the author pass leaves it out.
export function suggestionsFor(
  groups: Map<string, Printed[]>,
  blocked: Set<string>,
  pairs: boolean,
): NameSuggestion[] {
  const out: NameSuggestion[] = [];
  for (const key of blocked) {
    const rows = groups.get(key)!;
    out.push({
      reason: rows.some((r) => !r.institution) ? "no institution" : "different institutions",
      names: [mostCommon(rows.map((r) => r.name))],
      institutions: schoolsOf(rows),
    });
  }
  if (!pairs) return out;
  const keys = [...groups.keys()].sort();
  const parts = new Map(keys.map((k) => [k, k.split(" ")]));
  for (let i = 0; i < keys.length; i += 1) {
    for (let j = i + 1; j < keys.length; j += 1) {
      const [a, b] = [keys[i], keys[j]];
      const pa = parts.get(a)!;
      const pb = parts.get(b)!;
      let reason: NameSuggestion["reason"] | null = null;
      if (
        pa.length > 1 &&
        pb.length > 1 &&
        pa[0] === pb[0] &&
        pa[pa.length - 1] === pb[pb.length - 1] &&
        (pa.length !== pb.length || pa.slice(1, -1).join(" ")[0] === pb.slice(1, -1).join(" ")[0])
      ) {
        reason = "middle name or initial";
      } else if (a.length >= 8 && distance(a, b) === 1) {
        reason = "near spelling";
      }
      if (!reason) continue;
      const rows = [...groups.get(a)!, ...groups.get(b)!];
      out.push({
        reason,
        names: [
          mostCommon(groups.get(a)!.map((r) => r.name)),
          mostCommon(groups.get(b)!.map((r) => r.name)),
        ],
        institutions: schoolsOf(rows),
      });
    }
  }
  return out;
}
