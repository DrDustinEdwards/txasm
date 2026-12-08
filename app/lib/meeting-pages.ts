// The pages of a public meeting that sitemap.xml and llms.txt list. The program page only once the meeting has a built
// program (a meeting with none has a stub that points to the archive, left out and noindex); the abstracts page only when
// the meeting has accepted abstracts.
export function meetingPages(
  meeting: { slug: string; abstractCount: number },
  slugsWithProgram: readonly string[],
): Array<{ kind: "program" | "abstracts"; path: string }> {
  return [
    ...(slugsWithProgram.includes(meeting.slug)
      ? [{ kind: "program" as const, path: `/meetings/${meeting.slug}/program` }]
      : []),
    ...(meeting.abstractCount > 0
      ? [{ kind: "abstracts" as const, path: `/meetings/${meeting.slug}/abstracts` }]
      : []),
  ];
}
