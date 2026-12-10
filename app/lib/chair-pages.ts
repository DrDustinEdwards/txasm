/** The icon a page has in the admin menu (the keys of ICONS in routes/admin.layout.tsx). */
type StepIcon = "people" | "assign" | "decide" | "award" | "program" | "book" | "ticket" | "queue";

type Step = { to: string; label: string; icon: StepIcon };

/**
 * The pages a chair may open for a meeting (each route checks the grant itself), in the order a chair uses them, in the
 * two groups the admin's meeting page uses. The one list: the chair's front door and the admin menu both read it, and
 * each label is the name the page gives itself (its heading and tab title), so one page is never called two things. A
 * chair has no "Set up" group: fees, categories and roles are the site owner's.
 */
export function chairSteps(editionId: string): Array<{ title: string; steps: Step[] }> {
  const base = `/admin/editions/${editionId}`;
  return [
    {
      title: "Choose the Talks",
      steps: [
        { to: `${base}/review`, label: "Reviewers", icon: "assign" },
        { to: `${base}/decisions`, label: "Decisions", icon: "decide" },
        { to: `${base}/judging`, label: "Judging", icon: "award" },
      ],
    },
    {
      title: "Run the Meeting",
      steps: [
        { to: `${base}/program`, label: "Program", icon: "program" },
        { to: `${base}/book`, label: "Book", icon: "book" },
        { to: `${base}/registrations`, label: "Registrations", icon: "people" },
        { to: `${base}/payments`, label: "Payments", icon: "ticket" },
        { to: `${base}/check-in`, label: "Check-In", icon: "ticket" },
        { to: `${base}/certificates`, label: "Certificates", icon: "award" },
        { to: `${base}/presenters`, label: "Presenters", icon: "people" },
        { to: `${base}/speakers`, label: "Speakers", icon: "people" },
        { to: `${base}/sponsors`, label: "Sponsors", icon: "award" },
        { to: `${base}/emails`, label: "Sent Email", icon: "queue" },
        { to: `${base}/people`, label: "Who Served", icon: "people" },
      ],
    },
  ];
}
