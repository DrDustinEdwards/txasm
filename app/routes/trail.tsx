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
  const [page, editions, programs, books] = await Promise.all([
    da.trail.getPage(),
    da.editions.listPublic(),
    da.documents.listByCategory("program"),
    da.documents.listByCategory("abstract_book"),
  ]);
  return { ...page, hrefs: meetingHrefs(editions, programs, books) };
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

function placeLine(m: { noMeeting: boolean; virtual: boolean; place: string | null }): string {
  if (m.noMeeting) return "No meeting";
  if (m.virtual) return m.place ? `Virtual, ${m.place}` : "Virtual";
  return m.place ?? "Host city not recorded";
}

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
  return (
    <Stack gap={7}>
      <Stack as="header" gap={4}>
        <Title as="h1" size={2}>
          Host cities of the Texas Branch
        </Title>
        <p className="cap-muted cap-measure">
          The Texas Branch of the American Society for Microbiology has met in {cities.length}{" "}
          cities since 1941.
        </p>
      </Stack>

      <TrailMap cities={mapCities} hrefs={hrefs} />

      <Stack as="section" aria-labelledby="cities-heading">
        <Title id="cities-heading" size={4}>
          Cities
        </Title>
        <ul className="cap-grid" data-cols="4" data-gap="3">
          {cities.map((c) => (
            <li key={c.id}>
              <article className="cap-card">
                <h3>{c.label}</h3>
                <Text size="small" tone="muted">
                  {c.meetings
                    .map((m) => m.year)
                    .sort((a, b) => b - a)
                    .join(", ")}
                </Text>
              </article>
            </li>
          ))}
        </ul>
      </Stack>

      <Stack as="section" aria-labelledby="timeline-heading">
        <Title id="timeline-heading" size={4}>
          Branch meetings
        </Title>
        <Stack as="ul" gap={2}>
          {meetings.map((m) => {
            const key = `${m.season}-${m.year}`;
            const href = hrefs[key];
            const label = meetingLabel(m);
            const footnote = noteFor(key);
            return (
              <li key={key}>
                {href ? <Link to={href}>{label}</Link> : label}
                {footnote ? mark(footnote.n) : null}, {placeLine(m)}
              </li>
            );
          })}
        </Stack>
        <Stack as="ul" gap={1} aria-label="Notes">
          {footnotes.map((f) => (
            <li key={f.key}>
              <Text size="small" tone="muted">
                {mark(f.n)} {f.note}
                {noteHost(f.href) ? (
                  <>
                    {" "}
                    (<a href={f.href!}>{noteHost(f.href)}</a>)
                  </>
                ) : null}
              </Text>
            </li>
          ))}
        </Stack>
      </Stack>

      <Stack as="section" aria-labelledby="national-heading">
        <Title id="national-heading" size={4}>
          National meetings in Texas
        </Title>
        <Stack as="ul" gap={2}>
          {trail.national.map((n) => (
            <li key={n.year}>
              {n.year}, {n.city}, {n.meeting}
            </li>
          ))}
        </Stack>
      </Stack>
    </Stack>
  );
}
