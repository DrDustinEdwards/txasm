// The pages of a public meeting that sitemap.xml and llms.txt list: the meeting's own page always; the program page
// only once the meeting has a built program (one with none sends the reader to the printed program); the abstracts page
// only when the meeting has accepted abstracts.
export function meetingPages(
  meeting: { slug: string; abstractCount: number },
  slugsWithProgram: readonly string[],
): Array<{ kind: "meeting" | "program" | "abstracts"; path: string }> {
  return [
    { kind: "meeting" as const, path: `/meetings/${meeting.slug}` },
    ...(slugsWithProgram.includes(meeting.slug)
      ? [{ kind: "program" as const, path: `/meetings/${meeting.slug}/program` }]
      : []),
    ...(meeting.abstractCount > 0
      ? [{ kind: "abstracts" as const, path: `/meetings/${meeting.slug}/abstracts` }]
      : []),
  ];
}
