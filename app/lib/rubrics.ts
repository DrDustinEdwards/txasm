// The branch's two judging rubrics, as its paper score sheets print them: posters are scored 1 to 5 on ten items, each
// level described, and talks 0 to 6 on nine items. An entry is scored with the rubric of its format. The standard
// items are what a chair loads into a meeting and can then edit; the scales are fixed. Pure, so pages can import it.
import type { AbstractFormat } from "./vocab";

const RUBRIC_SECTIONS = ["content", "delivery", "impact", "talk"] as const;
export type RubricSection = (typeof RUBRIC_SECTIONS)[number];

export const RUBRIC_SECTION_LABELS: Record<RubricSection, string> = {
  content: "Content",
  delivery: "Delivery",
  impact: "Importance and Impact",
  talk: "Oral Presentation",
};

interface Rubric {
  label: string;
  min: number;
  max: number;
  sections: readonly RubricSection[];
  /** The words for the scores that have them. */
  scoreWords: Partial<Record<number, string>>;
  instructions: string;
}

export const RUBRICS: Record<AbstractFormat, Rubric> = {
  poster: {
    label: "Poster Rubric",
    min: 1,
    max: 5,
    sections: ["content", "delivery", "impact"],
    scoreWords: {
      1: "Emerging",
      2: "Developing",
      3: "Good",
      4: "Very Good",
      5: "Exceptional",
    },
    instructions: "For each of the categories, assign a score of 1 through 5.",
  },
  oral: {
    label: "Oral Rubric",
    min: 0,
    max: 6,
    sections: ["talk"],
    scoreWords: { 0: "Very Poor", 6: "Excellent" },
    instructions: "Score each item from 0 (very poor) to 6 (excellent).",
  },
};

/** The rubrics in the order pages list them. */
export const RUBRIC_KINDS: readonly AbstractFormat[] = ["poster", "oral"];

/** Every score a rubric allows, lowest first. */
export const scoresOf = (kind: AbstractFormat): number[] => {
  const { min, max } = RUBRICS[kind];
  return Array.from({ length: max - min + 1 }, (_, i) => min + i);
};

/** The scores a posted sheet carries, by item. A blank one is left out, so it is refused as missing, never read as 0. */
export function postedScores(form: Iterable<[string, unknown]>): Record<string, number> {
  const scores: Record<string, number> = {};
  for (const [name, value] of form) {
    if (name.startsWith("score-") && String(value).trim() !== "") {
      scores[name.slice("score-".length)] = Number(value);
    }
  }
  return scores;
}

export interface StandardItem {
  section: RubricSection;
  label: string;
  description: string | null;
  /** What each score means, lowest first; null where the sheet describes none. */
  levels: string[] | null;
}

const poster = (
  section: RubricSection,
  label: string,
  description: string,
  levels: string[],
): StandardItem => ({ section, label, description, levels });

const talk = (label: string): StandardItem => ({
  section: "talk",
  label,
  description: null,
  levels: null,
});

export const STANDARD_RUBRICS: Record<AbstractFormat, readonly StandardItem[]> = {
  poster: [
    poster(
      "content",
      "Accessibility",
      "How accessible is the poster to educated listeners from various backgrounds?",
      [
        "Scope too broad or too narrow; lacks depth; AND uses too much technical language / jargon",
        "Scope too broad or too narrow OR lacks depth OR uses too much technical language / jargon",
        "Reasonable scope and depth; lapses into detail that may not be accessible to the audience",
        "Good scope & depth without losing the audience in technical detail; a good learning experience",
        "Exceptional scope & depth; a true learning experience; exceeds expectations",
      ],
    ),
    poster("content", "Thesis", "How well was the central issue identified?", [
      "No clear statement offered",
      "Incomplete or unfocused",
      "Reasonably clear",
      "Clear and concise",
      "Clear, concise, engaging, and thought provoking",
    ]),
    poster("content", "Organization", "How well organized was the poster?", [
      "No clear information sequence; very difficult to follow",
      "Evidence of some organization but not in an optimal order; difficult to follow",
      "Ideas presented in logical sequence; reasonably easy to follow",
      "Presented in logical & interesting ways; easy to follow but not oversimplified",
      "Exceptional organization in light of the fact that the topic is complex",
    ]),
    poster(
      "content",
      "Evidence",
      "How well was evidence invoked to support the work's main claims?",
      [
        "No appropriate evidence was presented to support the presentation's central claim(s)",
        "Some evidence present, but is either insufficient or not clearly supportive of the main claim(s)",
        "Evidence used to support the central claim(s) is well chosen with some degree of detail",
        "Well chosen & detailed; connection between argument & evidence is clear; opposing evidence considered",
        "Well chosen, detailed, rich; very compelling; opposing evidence considered & refuted",
      ],
    ),
    poster("content", "Conclusions", "How well did the work draw conclusions?", [
      "No apparent conclusions; no discussion of implications",
      "Conclusions are restatements of previous statement(s)",
      "Brings closure with some synthesis but does not address implications",
      "Synthesizes the work; brings closure; alludes to broader implications",
      "Synthesizes; brings closure; conveys real implications; suggests new perspectives",
    ]),
    poster(
      "delivery",
      "Space / Layout",
      "How well did the author use the space for laying out info?",
      [
        "Poster is far too crowded or far too sparse; no graphics",
        "Too crowded or too sparse; graphics lack clear value; several redundancies",
        "A bit too crowded (or sparse); not all graphics add value; minor redundancies",
        "Well laid out; graphics add value and impact; no redundancies",
        "Perfectly laid out; graphics are of professional quality; highly polished work",
      ],
    ),
    poster("delivery", "Clarity / Mechanics", "How clear and error-free was the text?", [
      "Many unclear or ungrammatical passages; many typos",
      "Some unclear / ungrammatical text; a few typos",
      "Mostly clear, with few lapses; one or two minor typos / errors",
      "Clear and coherent text; error-free",
      "Exceptionally lucid and well written work; error free",
    ]),
    poster("delivery", "Confidence", "Speaking with viewers, how confident was the author?", [
      "Seemingly ill-at-ease; appeared to lack confidence",
      "Somewhat relaxed; seemed to lose confidence on occasion",
      "Reasonably relaxed / confident; recovered from minor lapses",
      "Relaxed, confident, and poised",
      "Exceptionally relaxed, confident, and poised",
    ]),
    poster("delivery", "Engagement", "Overall, how well did the poster engage viewers?", [
      "Not at all",
      "Minimally",
      "Moderately",
      "Consistently",
      "Exceptionally",
    ]),
    poster(
      "impact",
      "Impact",
      "In your opinion, how important is this research? What is its likely impact?",
      [
        "Importance and impact are not clear at this time",
        "Potentially important; may have a positive impact given further development",
        "Important; likely to have a positive impact",
        "Very important; very likely to have a positive impact",
        "Extremely important; almost certain to have a positive impact",
      ],
    ),
  ],
  oral: [
    talk("Quality of oral expression"),
    talk("Study put in context of published research"),
    talk("Clearly stated and valid hypothesis (purpose) and goals"),
    talk("Clearly stated and valid Materials and Methods"),
    talk("Clearly presented data"),
    talk("Quality of data analysis and valid conclusions"),
    talk("Quality of audiovisuals"),
    talk("Ability and knowledge to respond to questions"),
    talk("Effective time management"),
  ],
};
