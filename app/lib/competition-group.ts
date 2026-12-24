import { ABSTRACT_LEVEL_LABELS, type StudentLevel } from "~/lib/vocab";

/** The same name as a heading, label or pill on an admin page: "Undergraduate Oral". The plain one is what a recorded award keeps. */
export function competitionGroupTitle(
  level: StudentLevel,
  format: "oral" | "poster" | null,
  topic: string | null = null,
) {
  const name = format === "oral" ? "Oral" : format === "poster" ? "Poster" : null;
  const title = `${ABSTRACT_LEVEL_LABELS[level]} ${name ?? "(Oral or Poster Not Decided)"}`;
  return topic ? `${title}: ${topic}` : title;
}
