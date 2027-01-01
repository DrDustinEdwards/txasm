// The pages of a public meeting that sitemap.xml and llms.txt list: the meeting's own page always; the program page
// only once the meeting has a built program (one with none sends the reader to the printed program); the abstracts page
// only when the meeting has accepted abstracts. The next meeting's own address redirects to Registration
// (routes/meetings.$slug.tsx), so its page is listed there.
import { PAGES } from "./page-names";

export function meetingPages(
  meeting: { slug: string; abstractCount: number },
  slugsWithProgram: readonly string[],
  nextSlug?: string,
): Array<{ kind: "meeting" | "program" | "abstracts"; path: string }> {
  return [
    {
      kind: "meeting" as const,
      path: meeting.slug === nextSlug ? PAGES.registration.path : `/meetings/${meeting.slug}`,
    },
    ...(slugsWithProgram.includes(meeting.slug)
      ? [{ kind: "program" as const, path: `/meetings/${meeting.slug}/program` }]
      : []),
    ...(meeting.abstractCount > 0
      ? [{ kind: "abstracts" as const, path: `/meetings/${meeting.slug}/abstracts` }]
      : []),
  ];
}
