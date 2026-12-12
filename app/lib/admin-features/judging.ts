import { JUDGING_SCORES, JUDGING_SCORE_LABELS } from "../vocab";
import { AREA_NAMES, MEETINGS, PUBLIC_PAGES, type FeatureSection } from "./types";

const low = `${JUDGING_SCORES[0]} (${JUDGING_SCORE_LABELS[0].toLowerCase()})`;
const high = `${JUDGING_SCORES[JUDGING_SCORES.length - 1]} (${JUDGING_SCORE_LABELS[JUDGING_SCORE_LABELS.length - 1].toLowerCase()})`;

export const JUDGING_SECTIONS: FeatureSection[] = [
  {
    id: "judging",
    title: "Judging and Awards",
    intro: `Student judging and its results, and the awards the branch gives; officers need the ${AREA_NAMES.awards} area for awards.`,
    items: [
      {
        name: "Assign Judges",
        text: "Choose how many judges each student presentation gets and assign them automatically. You can remove a judge from a presentation.",
        tag: "Chairs",
        ...MEETINGS,
      },
      {
        name: "Who Judges What",
        text: "Judging shows each presentation against each judge, filled once scored. A presentation short of judges leads the grid and says how many more it needs.",
        tag: "Chairs",
        ...MEETINGS,
      },
      {
        name: "Judge Conflicts",
        text: "A judge is not given a presentation they wrote, whose presenter they mentor, or from their own institution. A judge can also declare a conflict.",
        tag: "Chairs",
      },
      {
        name: "Judge Reminders",
        text: "Email judges with unfinished scoring. Nobody is emailed twice within 12 hours.",
        tag: "Chairs",
        ...MEETINGS,
      },
      {
        name: "Judging Rubric",
        text: `Each meeting has its own items, in a Content group and a Presentation group. Each is scored ${low} to ${high}.`,
        tag: "Chairs",
        ...MEETINGS,
      },
      {
        name: "Score Presentations",
        text: "Judges see the presentations assigned to them and score each one.",
        tag: "Signed In",
        to: "/judging",
        label: "My Judging",
      },
      {
        name: "Close Judging",
        text: "Close judging so scores cannot change, and open it again if needed.",
        tag: "Chairs",
        ...MEETINGS,
      },
      {
        name: "Judging Results",
        text: "Each group, such as Undergraduate oral, is ranked by the average of the judges' totals. Download a spreadsheet.",
        tag: "Chairs",
        ...MEETINGS,
      },
      {
        name: "Record an Award",
        text: "Record a winner from the results as an award recipient, with a placement.",
        tag: "Chairs",
        ...MEETINGS,
      },
      {
        name: "Manage Awards",
        text: "Add awards with a description, the namesake's bio and whether it is a student award. List recipients by year.",
        tag: "Officers",
        to: "/admin/awards",
        label: "Awards",
      },
      {
        name: "Search Recipients",
        text: "Visitors search past recipients by name, institution, mentor, award or year.",
        tag: "Everyone",
        to: PUBLIC_PAGES.awardees.path,
        label: PUBLIC_PAGES.awardees.name,
      },
    ],
  },
];
