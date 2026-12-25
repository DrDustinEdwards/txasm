// How results are ranked against each other. Entries compete with others of the same level and format, so scored with
// the same rubric; where an award takes only one topic (Medical Microbiology, General Microbiology), that topic's
// entries are ranked on their own. The poster awards name no topic but are given in each one (the branch's winners since
// 2016 are a first, second, and third in each poster topic), so posters are ranked within their own topic.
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
      // `awardId` is the award a group's winners are recorded under, when only one can be meant: two awards for the same
      // level and format with no topic to tell them apart leave the choice to the chair, as does one for another topic.
      const matching = awards.filter((a) => a.level === level && a.format === format);
      const only = (list: typeof matching) => (list.length === 1 ? list[0].id : null);
      const general = only(matching.filter((a) => !a.categoryLine));
      const taken = new Set<T>();
      const take = (topic: string | null, awardId: string | null, takes: (r: T) => boolean) => {
        const entries = own.filter((r) => !taken.has(r) && takes(r));
        for (const r of entries) taken.add(r);
        return { level, format, topic, awardId, entries: rankEntries(entries) };
      };
      const groups = matching.flatMap(({ id, categoryLine: line }) =>
        line ? take(line, id, (r) => inCategory(r.category, line)) : [],
      );
      if (format === "poster") {
        const topics = new Set(own.flatMap((r) => r.category ?? []));
        for (const topic of [...topics].sort((a, b) => a.localeCompare(b))) {
          groups.push(take(topic, general, (r) => r.category === topic));
        }
      }
      const split = groups.filter((group) => group.entries.length > 0);
      if (split.length === 0) return [take(null, general, () => true)];
      const rest = take("Other Topics", general, () => true);
      return rest.entries.length > 0 ? [...split, rest] : split;
    }),
  );
}
