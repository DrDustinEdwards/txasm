// How a person's other schools read: "Rice University, 2015 to 2019", "Texas A&M University, since 2020". The person's
// own institution is the one on their record; these sit beside it (person_institution). No end year means they are
// there now.

interface SchoolRow {
  institution: string;
  fromYear: number | null;
  toYear: number | null;
}

/** The years a school covers: "2015 to 2019", "since 2020", "until 2019", or nothing when neither is known. */
export function schoolYears(s: Pick<SchoolRow, "fromYear" | "toYear">): string {
  if (s.fromYear && s.toYear) return `${s.fromYear} to ${s.toYear}`;
  if (s.fromYear) return `since ${s.fromYear}`;
  if (s.toYear) return `until ${s.toYear}`;
  return "";
}

export function schoolLine(s: SchoolRow): string {
  return [s.institution, schoolYears(s)].filter(Boolean).join(", ");
}

/** A year typed in a form: empty is no year, anything else must be a whole number (the data layer checks the range). */
export function yearFrom(value: string): number | null {
  const text = value.trim();
  if (!text) return null;
  return /^\d{4}$/.test(text) ? Number(text) : Number.NaN;
}

/** A school on a list: the one on their record, then "also" the others they are or were at. */
export function schoolsLine(p: { institution: string | null; otherSchools: string[] }): string {
  const main = p.institution ?? "";
  const others = p.otherSchools.join("; ");
  return others ? `${main}${main ? "; also " : "Also "}${others}` : main;
}
