// The pages a chair may open for a meeting (each route checks the grant itself), in the order a chair uses them.
export function chairPages(editionId: string): Array<{ label: string; href: string }> {
  const base = `/admin/editions/${editionId}`;
  return [
    { label: "Assign reviewers", href: `${base}/review` },
    { label: "Decisions", href: `${base}/decisions` },
    { label: "Student award judging", href: `${base}/judging` },
    { label: "Program", href: `${base}/program` },
    { label: "Abstract book", href: `${base}/book` },
    { label: "Registrations", href: `${base}/registrations` },
    { label: "Invited speakers", href: `${base}/speakers` },
    { label: "Sponsors", href: `${base}/sponsors` },
    { label: "Who served", href: `${base}/people` },
  ];
}
