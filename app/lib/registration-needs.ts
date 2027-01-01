// What the people running a meeting need counts of: how many of each fee and add-on were ordered, and the dietary and
// access answers grouped. The answers are free text, so each group is an answer typed the same way (case and spacing
// aside); nothing is read into them. Pure, so the grouping and the words are tested without a page.

type RowLike = {
  status: string;
  dietary: string | null;
  accessNeeds: string | null;
  categoryLabel: string;
  items: readonly { label: string; quantity: number }[];
};

/** Answers that say there is nothing to plan for. Anything else is listed as typed. */
const NONE = new Set([
  "none",
  "no",
  "nope",
  "n/a",
  "na",
  "nothing",
  "-",
  "no restrictions",
  "no dietary restrictions",
  "no dietary needs",
  "no needs",
]);

const clean = (text: string) => text.trim().replace(/\s+/g, " ");
const keyOf = (text: string) =>
  clean(text)
    .toLowerCase()
    .replace(/[.!\s]+$/, "");

export interface AnswerCounts {
  /** Active registrations that answered with anything. */
  answered: number;
  /** Of those, how many said there is nothing to plan for. */
  none: number;
  /** Each different answer with how many gave it, the most common first. */
  groups: { answer: string; count: number }[];
}

export function countAnswers(answers: readonly (string | null)[]): AnswerCounts {
  const seen = new Map<string, { answer: string; count: number; spellings: Map<string, number> }>();
  let answered = 0;
  let none = 0;
  for (const raw of answers) {
    if (!raw || !raw.trim()) continue;
    answered += 1;
    const key = keyOf(raw);
    if (NONE.has(key)) {
      none += 1;
      continue;
    }
    const spelling = clean(raw);
    const group = seen.get(key) ?? { answer: spelling, count: 0, spellings: new Map() };
    group.count += 1;
    group.spellings.set(spelling, (group.spellings.get(spelling) ?? 0) + 1);
    seen.set(key, group);
  }
  const groups = [...seen.values()].map((g) => ({
    // The spelling most people used; the first one seen when it is a tie.
    answer: [...g.spellings].sort((a, b) => b[1] - a[1])[0]![0],
    count: g.count,
  }));
  groups.sort((a, b) => b.count - a.count || a.answer.localeCompare(b.answer));
  return { answered, none, groups };
}

export interface Needs {
  active: number;
  /** Fees and add-ons ordered by active registrations: how many of each, the most first. */
  ordered: { label: string; quantity: number }[];
  /** Null when the person may not read the answers (only the meeting's chair does). */
  dietary: AnswerCounts | null;
  access: AnswerCounts | null;
}

export function registrationNeeds(rows: readonly RowLike[], canReadAnswers: boolean): Needs {
  const active = rows.filter((row) => row.status === "active");
  const by = new Map<string, number>();
  for (const row of active) {
    for (const item of [{ label: row.categoryLabel, quantity: 1 }, ...row.items])
      by.set(item.label, (by.get(item.label) ?? 0) + item.quantity);
  }
  return {
    active: active.length,
    ordered: [...by]
      .map(([label, quantity]) => ({ label, quantity }))
      .sort((a, b) => b.quantity - a.quantity || a.label.localeCompare(b.label)),
    dietary: canReadAnswers ? countAnswers(active.map((row) => row.dietary)) : null,
    access: canReadAnswers ? countAnswers(active.map((row) => row.accessNeeds)) : null,
  };
}
