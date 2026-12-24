// How results are ranked against each other. Entries compete with others of the same level and format, so scored with
// the same rubric; where an award takes only one topic (Medical Microbiology, General Microbiology), that topic's
// entries are ranked on their own.
import { type AwardCompetition, inCategory } from "../award-competition";
import { type AbstractFormat, STUDENT_LEVELS, type StudentLevel } from "../vocab";
import { rankEntries } from "./judging-model";

interface Ranked {
  level: StudentLevel;
  format: AbstractFormat | null;
  category: string | null;
  totals: number[];
}

export function resultGroups<T extends Ranked>(
  rows: T[],
  awards: (AwardCompetition & { id: string })[],
) {
  const formats: (AbstractFormat | null)[] = ["oral", "poster", null];
  return STUDENT_LEVELS.flatMap((level) =>
    formats.flatMap((format) => {
      const own = rows.filter((r) => r.level === level && r.format === format);
      // Every oral and poster group is listed; an undecided one only when it has entries.
      if (format === null && own.length === 0) return [];
      const matching = awards.filter((a) => a.level === level && a.format === format);
      const general = matching.find((a) => !a.categoryLine)?.id ?? null;
      const topics = matching.filter(
        (a) => a.categoryLine && own.some((r) => inCategory(r.category, a.categoryLine!)),
      );
      const group = (entries: T[], topic: string | null, awardId: string | null) => ({
        level,
        format,
        topic,
        /** The award this group's winners are most likely recorded under. */
        awardId,
        entries: rankEntries(entries),
      });
      if (topics.length === 0) return [group(own, null, general ?? matching[0]?.id ?? null)];
      const taken = new Set<T>();
      const split = topics.map((award) => {
        const entries = own.filter(
          (r) => !taken.has(r) && inCategory(r.category, award.categoryLine!),
        );
        for (const r of entries) taken.add(r);
        return group(entries, award.categoryLine, award.id);
      });
      const rest = own.filter((r) => !taken.has(r));
      return rest.length > 0 ? [...split, group(rest, "Other Topics", general)] : split;
    }),
  );
}
