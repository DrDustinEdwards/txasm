import { isHttpUrl } from "@dustinedwards/site-runtime/url";
import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Link } from "capsomer/react/link";
import type { Route } from "./+types/trail";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { pageHead } from "~/lib/site-meta";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { meetingHrefs, meetingLabel } from "~/lib/trail";
import { TrailMap } from "~/components/trail-map";
import trailMap from "~/styles/trail-map.css?url";
import trail from "~/lib/trail-data.json";

export const headers = () => publicPageHeaders();
export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: trailMap }];

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: "/trail",
    name: "Trail",
    description:
      "Every host city of the Texas Branch ASM meetings since the branch's founding in 1941, and the national meetings held in Texas.",
  });
}

const SUPERSCRIPT = ["⁰", "¹", "²", "³", "⁴", "⁵", "⁶", "⁷", "⁸", "⁹"];
const mark = (n: number) =>
  String(n)
    .split("")
    .map((d) => SUPERSCRIPT[Number(d)])
    .join("");

// The meetings, cities and coordinates are in the database (admin/trail). What changes with the archive is which
// meetings have something to read: a built program, else a program PDF, else the abstract book.
export async function loader({ context }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [page, editions, programs, books, withProgram] = await Promise.all([
    da.trail.getPage(),
    da.editions.listPublic(),
    da.documents.listByCategory("program"),
    da.documents.listByCategory("abstract_book"),
    da.programSessions.listSlugsWithProgram(),
  ]);
  return { ...page, hrefs: meetingHrefs(editions, programs, books, new Set(withProgram)) };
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

// null when the host city is not on record: the list shows a dash, and the section says why once.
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

const decadeOf = (year: number) => Math.floor(year / 10) * 10;

export default function Trail({ loaderData }: Route.ComponentProps) {
  const { hrefs, cities, meetings } = loaderData;
  // Each meeting with a note gets the next footnote number, newest first.
  const footnotes = meetings
    .filter((m) => m.note)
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
  // The cities that hosted most first, then by name.
  const ranked = [...cities]
    .map((c) => {
      const years = c.meetings.map((m) => m.year);
      return {
        id: c.id,
        label: c.label,
        count: years.length,
        first: Math.min(...years),
        last: Math.max(...years),
      };
    })
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  const decades = new Map<number, typeof meetings>();
  for (const m of meetings) {
    const d = decadeOf(m.year);
    decades.set(d, [...(decades.get(d) ?? []), m]);
  }
  const held = meetings.filter((m) => !m.noMeeting).length;
  const decadeList = [...decades].sort(([a], [b]) => b - a);
  return (
    <Stack gap={7}>
      <Stack as="header" gap={3}>
        <Title as="h1" size={2}>
          Where the Texas Branch has met
        </Title>
        <p className="cap-muted cap-measure">
          {held} meetings in {cities.length} cities since 1941. Select a dot or a city to see its
          meetings.
        </p>
        <p className="trail-jump">
          <a href="#meetings-heading">Meetings by decade</a>
          <a href="#national-heading">National meetings in Texas</a>
        </p>
      </Stack>

      <div className="trail-layout">
        <TrailMap cities={mapCities} hrefs={hrefs} />
        <section aria-labelledby="cities-heading" className="trail-cities-wrap">
          <Title as="h2" id="cities-heading" size={4}>
            Cities
          </Title>
          <table className="trail-cities">
            <caption className="cap-sr-only">Host cities, most meetings first</caption>
            <thead>
              <tr>
                <th scope="col">City</th>
                <th scope="col" className="trail-num">
                  Meetings
                </th>
                <th scope="col">Years</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((c) => (
                <tr key={c.id}>
                  <th scope="row">{c.label}</th>
                  <td className="trail-num">{c.count}</td>
                  <td>{c.first === c.last ? c.first : `${c.first} to ${c.last}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <Stack as="section" gap={4} aria-labelledby="meetings-heading">
        <Title as="h2" id="meetings-heading" size={3}>
          Branch meetings by decade
        </Title>
        <p className="cap-muted">
          The host city is not on record for many meetings before 2000; those show a dash.
        </p>
        <div className="trail-decades">
          {decadeList.map(([decade, list]) => (
            <section key={decade} aria-labelledby={`decade-${decade}`}>
              <Title as="h3" id={`decade-${decade}`} size={5}>
                {decade}s
              </Title>
              <ul className="trail-meetings">
                {list.map((m) => {
                  const key = `${m.season}-${m.year}`;
                  const href = hrefs[key];
                  const label = meetingLabel(m);
                  const footnote = noteFor(key);
                  return (
                    <li key={key}>
                      <span className="trail-meeting-name">
                        {href ? <Link to={href}>{label}</Link> : label}
                        {footnote ? mark(footnote.n) : null}
                      </span>
                      <PlaceCell place={placeLine(m)} />
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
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
        <Title as="h2" id="national-heading" size={3}>
          National meetings in Texas
        </Title>
        <p className="cap-muted">
          The American Society for Microbiology&apos;s own meetings held in Texas.
        </p>
        <ul className="trail-meetings trail-national">
          {trail.national.map((n) => (
            <li key={n.year}>
              <span className="trail-meeting-name">{n.year}</span>
              <span className="trail-meeting-place">
                {n.city}: {n.meeting}
              </span>
            </li>
          ))}
        </ul>
      </Stack>
    </Stack>
  );
}
