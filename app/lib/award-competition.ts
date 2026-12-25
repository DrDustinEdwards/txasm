// Which presentations compete for an award, and the category line its certificate prints. The award record holds them;
// where it says nothing they are read from its description ("... Oral Presentation of Graduate Student research in
// Medical Microbiology."). Pure, so the results page, the certificates and the award's form agree.
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import type { AbstractFormat, AbstractLevel, StudentLevel } from "./vocab";

export interface AwardCompetitionRecord {
  description: string | null;
  competitionLevel: StudentLevel | null;
  competitionFormat: AbstractFormat | null;
  categoryLine: string | null;
}

export interface AwardCompetition {
  level: AbstractLevel | null;
  format: AbstractFormat | null;
  categoryLine: string | null;
}

export function fromDescription(description: string | null): AwardCompetition {
  const text = htmlToText(description ?? "");
  return {
    level: /\bUndergraduate Student/.test(text)
      ? "undergraduate"
      : /\bGraduate Student research/.test(text)
        ? "graduate"
        : /\bPostdoctoral Fellow\b/.test(text)
          ? "postdoctoral"
          : null,
    format: /\bOral Presentation/.test(text)
      ? "oral"
      : /\bPoster Presentation/.test(text)
        ? "poster"
        : null,
    categoryLine: /\bresearch in ((?:[A-Z][A-Za-z-]+ )*Microbiology)\b/.exec(text)?.[1] ?? null,
  };
}

export function awardCompetition(award: AwardCompetitionRecord): AwardCompetition {
  const read = fromDescription(award.description);
  return {
    level: award.competitionLevel ?? read.level,
    format: award.competitionFormat ?? read.format,
    categoryLine: award.categoryLine?.trim() || read.categoryLine,
  };
}

/** Whether an award can go to an entry: an award that names a level or a format takes only that one. */
export const awardFits = (
  award: Pick<AwardCompetition, "level" | "format">,
  entry: { level: AbstractLevel | null; format: AbstractFormat | null },
) =>
  (!award.level || award.level === entry.level) && (!award.format || award.format === entry.format);

/** Whether an abstract's topic ("Medical Microbiology: Viruses") falls under an award's category line. */
export const inCategory = (categoryName: string | null, categoryLine: string) =>
  (categoryName ?? "").toLowerCase().includes(categoryLine.toLowerCase());
