import type { Step } from "~/components/step-list";

/**
 * The pages a chair may open for a meeting (each route checks the grant itself), in the order a chair uses them, in the
 * two groups the admin's meeting page uses, each with a line on what it is for. A chair has no "Set up" group: fees,
 * categories and roles are the site owner's.
 */
export function chairSteps(editionId: string): Array<{ title: string; steps: Step[] }> {
  const base = `/admin/editions/${editionId}`;
  return [
    {
      title: "Choose the talks",
      steps: [
        {
          to: `${base}/review`,
          label: "Assign reviewers",
          detail: "Give each abstract its reviewers and see who has not finished.",
        },
        {
          to: `${base}/decisions`,
          label: "Decisions",
          detail: "Accept, ask for changes or decline, then release the results to authors.",
        },
        {
          to: `${base}/judging`,
          label: "Student award judging",
          detail: "Assign judges, set the rubric and read the results.",
        },
      ],
    },
    {
      title: "Run the meeting",
      steps: [
        {
          to: `${base}/program`,
          label: "Program",
          detail: "Sessions, talks and the program PDF.",
        },
        {
          to: `${base}/book`,
          label: "Abstract book",
          detail: "Arrange the accepted abstracts and publish the book.",
        },
        {
          to: `${base}/registrations`,
          label: "Registrations",
          detail: "Who has registered, payments and check-in.",
        },
        {
          to: `${base}/speakers`,
          label: "Invited speakers",
          detail: "Keynotes and lectures, for the program.",
        },
        { to: `${base}/sponsors`, label: "Sponsors", detail: "Who supports the meeting." },
        {
          to: `${base}/people`,
          label: "Who served",
          detail: "The record of who served, for the public page.",
        },
      ],
    },
  ];
}
