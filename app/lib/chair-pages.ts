type Step = { to: string; label: string };

/**
 * The pages a chair may open for a meeting (each route checks the grant itself), in the order a chair uses them, in the
 * two groups the admin's meeting page uses. A chair has no "Set up" group: fees,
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
        },
        {
          to: `${base}/decisions`,
          label: "Decisions",
        },
        {
          to: `${base}/judging`,
          label: "Student award judging",
        },
      ],
    },
    {
      title: "Run the meeting",
      steps: [
        {
          to: `${base}/program`,
          label: "Program",
        },
        {
          to: `${base}/book`,
          label: "Abstract book",
        },
        {
          to: `${base}/registrations`,
          label: "Registrations",
        },
        { to: `${base}/check-in`, label: "Check-in" },
        { to: `${base}/certificates`, label: "Certificates" },
        {
          to: `${base}/presenters`,
          label: "Presenters",
        },
        {
          to: `${base}/speakers`,
          label: "Invited speakers",
        },
        { to: `${base}/sponsors`, label: "Sponsors" },
        { to: `${base}/emails`, label: "Sent email" },
        {
          to: `${base}/people`,
          label: "Who served",
        },
      ],
    },
  ];
}
