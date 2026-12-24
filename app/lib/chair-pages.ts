type Step = { to: string; label: string };

/**
 * The pages a chair may open for a meeting (each route checks the grant itself), in the order a chair uses them, in the
 * two groups of the chair's front door. The admin menu groups the same pages by phase (lib/admin-nav.ts); a test checks
 * that every page here is in the menu under the same name, and each label is the name the page gives itself (its
 * heading and tab title), so one page is never called two things. A
 * chair has no "Set up" group: fees, categories and roles are the site owner's.
 */
export function chairSteps(editionId: string): Array<{ title: string; steps: Step[] }> {
  const base = `/admin/editions/${editionId}`;
  return [
    {
      title: "Choose the Talks",
      steps: [
        { to: `${base}/review`, label: "Reviewers" },
        { to: `${base}/decisions`, label: "Decisions" },
        { to: `${base}/judging`, label: "Judging" },
      ],
    },
    {
      title: "Run the Meeting",
      steps: [
        { to: `${base}/planning`, label: "Planning" },
        { to: `${base}/program`, label: "Program" },
        { to: `${base}/book`, label: "Abstract Book" },
        { to: `${base}/registrations`, label: "Registrations" },
        { to: `${base}/payments`, label: "Payments" },
        { to: `${base}/check-in`, label: "Check-In" },
        { to: `${base}/certificates`, label: "Certificates" },
        { to: `${base}/presenters`, label: "Presenters" },
        { to: `${base}/speakers`, label: "Speakers" },
        { to: `${base}/sponsors`, label: "Sponsors" },
        { to: `${base}/emails`, label: "Emails" },
        { to: `${base}/people`, label: "Who Served" },
      ],
    },
  ];
}
