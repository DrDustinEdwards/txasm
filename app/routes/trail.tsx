import { isHttpUrl } from "@dustinedwards/site-runtime/url";
import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Link } from "capsomer/react/link";
import type { Route } from "./+types/trail";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { pageHead, siteNameOf } from "~/lib/site-meta";
import { PAGES } from "~/lib/page-names";
import { STATE_NAME } from "~/lib/brand";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { meetingHrefs, meetingLabel } from "~/lib/trail";
import { TrailMap } from "~/components/trail-map";
import trailMap from "~/styles/trail-map.css?url";

export const headers = () => publicPageHeaders();
export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: trailMap }];

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: PAGES.trail.path,
    name: PAGES.trail.name,
    description: `Every host city of the ${siteNameOf(matches)} meetings, and the national meetings held in ${STATE_NAME}.`,
  });
}

const SUPERSCRIPT = ["⁰", "¹", "²", "³", "⁴", "⁵", "⁶", "⁷", "⁸", "⁹"];
const mark = (n: number) =>
  String(n)
    .split("")
    .map((d) => SUPERSCRIPT[Number(d)])
    .join("");

// The meetings, cities, coordinates and the national meetings are in the database (admin/trail). What changes with the archive is which
// meetings have something to read: a built program, else a program PDF, else the abstract book.
export async function loader({ context }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [page, national, editions, documents, withProgram] = await Promise.all([
    da.trail.getPage(),
    da.trailNational.list(),
    da.editions.listPublic(),
    da.documents.listMeetingDocuments(),
    da.programSessions.listSlugsWithProgram(),
  ]);
  return {
    ...page,
    national,
    hrefs: meetingHrefs(editions, documents, new Set(withProgram)),
  };
}

// The site a note links to, or null for a stored value that is not a usable web address, so one bad row cannot take
// the page down.
function noteHost(href: string | null): string | null {
  if (!href || !isHttpUrl(href)) return null;
  try {
    return new URL(href).host || null;
  } catch {
    return null;
  }
}

// null when the host city is not on record: the list shows a dash, named for screen readers.
function placeLine(m: {
  noMeeting: boolean;
  virtual: boolean;
  place: string | null;
}): string | null {
  if (m.noMeeting) return "No meeting";
  if (m.virtual) return m.place ? `Virtual, ${m.place}` : "Virtual";
  return m.place;
}

function PlaceCell({ place }: { place: string | null }) {
  return place ? (
    <span className="trail-meeting-place">{place}</span>
  ) : (
    <span className="trail-meeting-place" data-unknown="">
      <span aria-hidden="true">&ndash;</span>
      <span className="cap-sr-only">City not on record</span>
    </span>
  );
}

export default function Trail({ loaderData }: Route.ComponentProps) {
  const { hrefs, cities, meetings, national } = loaderData;
  // Footnotes count up from the oldest meeting, so a new meeting never renumbers the ones before it. The list of
  // meetings runs newest first; the notes run in number order.
  const footnotes = meetings
    .filter((m) => m.note)
    .reverse()
    .map((m, i) => ({ key: `${m.season}-${m.year}`, n: i + 1, note: m.note!, href: m.noteHref }));
  const noteFor = (key: string) => footnotes.find((f) => f.key === key);
  const mapCities = cities.map((c) => ({
    id: c.id,
    name: c.name,
    label: c.label,
    latitude: c.latitude,
    longitude: c.longitude,
    meetings: c.meetings,
  }));
  return (
    <Stack gap={7}>
      <Stack as="header" gap={3}>
        <Title as="h1" size={2}>
          {PAGES.trail.name}
        </Title>
        <nav aria-label="On this page" className="page-jump">
          <a href="#meetings-heading">Branch Meetings</a>
          <a href="#national-heading">National Meetings in {STATE_NAME}</a>
        </nav>
      </Stack>

      <TrailMap cities={mapCities} hrefs={hrefs} />

      <Stack as="section" gap={4} aria-labelledby="meetings-heading">
        <Title as="h2" id="meetings-heading" size={4}>
          Branch Meetings
        </Title>
        <ul className="trail-meetings">
          {meetings.map((m) => {
            const key = `${m.season}-${m.year}`;
            const href = hrefs[key];
            const label = meetingLabel(m);
            const footnote = noteFor(key);
            return (
              <li key={key}>
                <span className="trail-meeting-name">
                  {href ? <Link to={href}>{label}</Link> : label}
                  {footnote ? mark(footnote.n) : null}
                </span>{" "}
                <PlaceCell place={placeLine(m)} />
              </li>
            );
          })}
        </ul>
        {footnotes.length > 0 ? (
          <ul className="trail-notes" aria-label="Notes">
            {footnotes.map((f) => (
              <li key={f.key}>
                <Text size="small" tone="muted">
                  {mark(f.n)} {f.note}
                  {noteHost(f.href) ? (
                    <>
                      {" "}
                      (<a href={f.href ?? undefined}>{noteHost(f.href)}</a>)
                    </>
                  ) : null}
                </Text>
              </li>
            ))}
          </ul>
        ) : null}
      </Stack>

      <Stack as="section" gap={3} aria-labelledby="national-heading">
        <Title as="h2" id="national-heading" size={4}>
          National Meetings in {STATE_NAME}
        </Title>
        <ul className="trail-meetings trail-national">
          {national.map((n) => (
            <li key={n.id}>
              <span className="trail-meeting-name">{n.year}</span>{" "}
              <span className="trail-meeting-place">
                {n.city}: {n.name}
              </span>
            </li>
          ))}
        </ul>
      </Stack>
    </Stack>
  );
}
