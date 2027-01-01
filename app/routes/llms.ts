// /llms.txt from Prelum's llmsResponse: the branch's public hubs and each public meeting's program and abstracts,
// for answer engines. Signed-in and admin pages are left out, as robots.txt leaves them out.
import { llmsResponse } from "@drdustinedwards/site-helpers/llms";
import { getDataAccess } from "~/lib/data-access";
import { meetingPages } from "~/lib/meeting-pages";
import { FEED_PATH, SITE_ORIGIN, siteLabelsOf } from "~/lib/site-meta";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import type { Route } from "./+types/llms";
import { dateRange, documentOnlyMeetings, venueLine } from "~/lib/meeting-display";
import { meetingName } from "~/lib/vocab";
import { PAGES } from "~/lib/page-names";
import { formatDeadline } from "~/lib/format";

type Upcoming = Awaited<
  ReturnType<ReturnType<typeof getDataAccess>["editions"]["listUpcoming"]>
>[number];

// The next meeting in plain sentences, so an assistant asked "when is the meeting" or "when are abstracts due" answers
// from the site: its dates and place, the abstract deadline and the registration close while each is open, and its page.
function nextMeeting(meeting: Upcoming | undefined): string[] | null {
  if (!meeting) return null;
  const when = dateRange(meeting.meetingStartsAt, meeting.meetingEndsAt);
  const where = venueLine(meeting.venueName, meeting.city);
  const deadline =
    meeting.submission === "open" ? formatDeadline(meeting.submissionDeadline) : null;
  const closes =
    meeting.registration === "open" ? formatDeadline(meeting.registrationClosesAt) : null;
  return [
    [`The ${meeting.name}`, when ? `is ${when}` : "has no date yet", where ? `at ${where}` : ""]
      .filter((part) => part.length > 0)
      .join(" ")
      .concat("."),
    ...(meeting.submission === "open"
      ? [
          `Abstracts are open${deadline ? ` until ${deadline}` : ""}: ${SITE_ORIGIN}${PAGES.registration.path}`,
        ]
      : []),
    meeting.registration === "open"
      ? `Registration is open${closes ? ` until ${closes}` : ""}: ${SITE_ORIGIN}${PAGES.registration.path}`
      : `Meeting page: ${SITE_ORIGIN}${PAGES.registration.path}`,
  ];
}

const hubs = (foundingYear: number | null) => [
  {
    path: "/meetings",
    title: "Meetings",
    description: "Past meetings, their programs, and their abstract archives.",
  },
  {
    path: "/abstracts",
    title: "Abstracts",
    description: "Search the accepted abstracts of every meeting by author, title, or topic.",
  },
  {
    path: "/awards",
    title: "Awards",
    description: "What each named award recognizes, who has received it, and how to nominate.",
  },
  {
    path: "/awardees",
    title: "Awardees",
    description: "The branch's named awards and their recipients.",
  },
  {
    path: "/award-nominations",
    title: "Award nominations",
    description: "How to nominate a member for an award.",
  },
  {
    path: "/branch-officers",
    title: "Branch officers",
    description: "Current officers, advisory board, and past officers.",
  },
  {
    path: "/trail",
    title: "Meeting trail",
    description: "Host cities of the branch meetings since its founding.",
  },
  {
    path: "/history",
    title: "History",
    description: `The branch since its founding${foundingYear ? ` in ${foundingYear}` : ""}, as a timeline.`,
  },
  {
    path: "/archives",
    title: "Archives",
    description:
      "The branch's historic documents: written histories, newsletters, and letterheads, each a PDF.",
  },
  {
    path: "/sponsorship",
    title: "Sponsorship",
    description: "Sponsoring the meetings and student microbiologists.",
  },
  {
    path: "/meetings?has=abstract-book",
    title: "Abstract Books",
    description: "The meetings with an abstract book, each a PDF.",
  },
  {
    path: "/meetings?has=program",
    title: "Programs",
    description: "The meetings with a program, each a PDF or the schedule.",
  },
  { path: "/contact", title: "Contact", description: "How to reach the branch." },
  {
    path: "/accessibility",
    title: "Accessibility",
    description: "The site's accessibility statement.",
  },
  {
    path: "/privacy",
    title: "Privacy",
    description: "What the site stores and which outside services it uses.",
  },
  {
    path: "/llms-full.txt",
    title: "Full text",
    description: "The text of every page of this guide in one file, for a model to read at once.",
  },
  {
    path: FEED_PATH,
    title: "RSS feed",
    description: "New newsletters, abstract books, and programs.",
  },
];

export async function loader({ request, context }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [settings, meetings, withProgram, noindex, upcoming, meetingDocs] = await Promise.all([
    da.settings.get(),
    da.editions.listPublic(),
    da.programSessions.listSlugsWithProgram(),
    da.pages.noindexPaths(),
    da.editions.listUpcoming(),
    da.documents.listMeetingDocuments(),
  ]);
  const next = nextMeeting(upcoming[0]);
  const labels = siteLabelsOf(settings);
  return llmsResponse({
    origin: SITE_ORIGIN,
    request,
    title: labels.name,
    summary: `The ${labels.full}: annual meetings, abstracts, awards, and newsletters for microbiologists across ${settings.stateName}.`,
    intro: [`Citation is welcome. Please cite the ${labels.name} and link the page's URL.`],
    sections: [
      ...(next ? [{ heading: "Next meeting", body: next }] : []),
      {
        heading: "Site",
        links: hubs(settings.foundingYear)
          .filter((hub) => !noindex.has(hub.path))
          .map((hub) => ({
            ...hub,
            url: `${SITE_ORIGIN}${hub.path}`,
          })),
      },
      {
        heading: "Meetings",
        links: meetings
          .flatMap((meeting) =>
            meetingPages(meeting, withProgram, upcoming[0]?.slug).map(({ kind, path }) => ({
              title: kind === "meeting" ? meeting.name : `${meeting.name}: ${kind}`,
              url: `${SITE_ORIGIN}${path}`,
            })),
          )
          .concat(
            // A meeting known only from its printed program or abstract book (meeting-archive.server.ts).
            documentOnlyMeetings(meetingDocs).map((m) => ({
              title: meetingName(m.season, m.year),
              url: `${SITE_ORIGIN}/meetings/${m.slug}`,
            })),
          ),
      },
    ],
  });
}
