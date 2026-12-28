// What an award certificate says when the chair has typed nothing: the branch's own certificate wording. Pure, so the
// settings page, the printed page and the data layer agree.
import type { AbstractFormat, AbstractLevel } from "./vocab";

/** The default heading, by whether the award is given for a presentation. */
export const awardHeading = (presents: boolean) =>
  presents
    ? "Certificate of Outstanding Scientific\nAchievement, Presented to"
    : "Certificate of Recognition";

export const PRESIDENT_TITLE = "President";

const FORMAT_PHRASES: Record<AbstractFormat, string> = { oral: "an oral", poster: "a poster" };

const STUDENT_PHRASES: Partial<Record<AbstractLevel, string>> = {
  undergraduate: "an Undergraduate Student",
  graduate: "a Graduate Student",
  high_school: "a High School Student",
  post_baccalaureate: "a Post-Baccalaureate Student",
  postdoctoral: "a Postdoctoral Fellow",
};

/** The words {presentation} and {student} stand for; "a" and "" where the record does not say. */
export const presentationWords = (format: AbstractFormat | null, level: AbstractLevel | null) => ({
  presentation: format ? FORMAT_PHRASES[format] : "a",
  student: (level && STUDENT_PHRASES[level]) || "",
});

/** The default sentence under the winner's name; none for an award that is not for a presentation. */
export function awardSentence(presents: boolean, student: string): string {
  if (!presents) return "";
  return student
    ? "for {presentation} presentation given by {student} at a State Meeting."
    : "for {presentation} presentation given at a State Meeting.";
}

const PLACES = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth"];

/** A recorded placement as the certificate prints it: "1st" is "First Place". "Certificate" or nothing prints none. */
export function awardPlaceWords(placement: string | null): string | null {
  const typed = placement?.trim() ?? "";
  if (!typed || /^certificate$/i.test(typed)) return null;
  const n = Number(/^(\d+)(?:st|nd|rd|th)?(?: place)?$/i.exec(typed)?.[1]);
  const word = PLACES[n - 1];
  return word ? `${word} Place` : typed;
}

/** An award's name for the certificate, which sets the word "Award" apart. */
export function awardNameParts(name: string): { title: string; award: boolean } {
  const title = name.replace(/\s+Award$/i, "");
  return { title, award: title !== name };
}
