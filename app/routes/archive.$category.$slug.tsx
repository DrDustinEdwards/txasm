import type { Route } from "./+types/archive.$category.$slug";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { ArchiveDocument } from "~/components/archive-document";
import { archiveCategory, loadArchiveDocument } from "~/lib/document-nav";
import { pageHead, siteNameOf } from "~/lib/site-meta";
import { pastMeetings } from "~/lib/meeting-archive.server";
import { abstractsLabel, belongsTo } from "~/lib/meeting-display";
import { meetingName } from "~/lib/vocab";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import documentPage from "~/styles/document-page.css?url";

export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: documentPage }];

export const headers = () => publicPageHeaders();

export function meta({ matches, location, loaderData }: Route.MetaArgs) {
  const title = loaderData?.doc?.title ?? "Document";
  return pageHead(matches, {
    path: location.pathname,
    name: title,
    description: `${title}, from the ${siteNameOf(matches)} archive of past meetings: the PDF to read in the browser or download.`,
  });
}

// TODO (cutover redirects): match the live per-document paths where reasonable
// and add redirects for any archive slugs that differ at DNS cutover.
export async function loader({ context, params }: Route.LoaderArgs) {
  const category = archiveCategory(params.category);
  if (!category) {
    throw new Response("Not found", { status: 404 });
  }
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const { file, ...page } = await loadArchiveDocument(da.documents, category, params.slug);
  const [object, meetings, documents] = await Promise.all([
    file ? (file.generated ? env.BOOKS : env.UPLOADS).head(file.key) : null,
    pastMeetings(da),
    da.documents.listMeetingDocuments(),
  ]);
  // The rest of this meeting (the one the document is linked to, or of its season and year): its abstracts and its
  // other document, so a reader goes on from the program to them.
  const linked = documents.find((d) => d.slug === params.slug);
  const meeting = linked ? meetings.find((m) => belongsTo(linked, m)) : undefined;
  const related = meeting
    ? [
        ...(meeting.abstracts > 0
          ? [
              {
                label: abstractsLabel(meeting.abstracts),
                href: `/meetings/${meeting.slug}/abstracts`,
              },
            ]
          : []),
        ...[category === "program" ? meeting.book : meeting.program].filter((d) => d !== null),
      ]
    : [];
  // Named for its meeting, as the meeting's other pages are ("2026 Fall Meeting Program"); the breadcrumb goes through
  // the meeting, and a program leads on to its meeting's things rather than to the next meeting's program.
  const kind = category === "program" ? "Program" : "Abstract Book";
  const name =
    page.doc.season && page.doc.year ? meetingName(page.doc.season, page.doc.year) : null;
  return {
    ...page,
    doc: name ? { ...page.doc, title: `${name} ${kind}` } : page.doc,
    prev: null,
    next: null,
    kind,
    crumbs: [
      { label: "Meetings", href: "/meetings" },
      ...(name && meeting ? [{ label: name, href: `/meetings/${meeting.slug}` }] : []),
    ],
    bytes: object?.size ?? null,
    related,
  };
}

export default function ArchiveDocumentPage({ loaderData }: Route.ComponentProps) {
  return <ArchiveDocument {...loaderData} />;
}
