import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Link } from "capsomer/react/link";
import type { Route } from "./+types/trail";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { pageHead } from "~/lib/site-meta";
import { SEASON_LABELS, type Season } from "~/lib/vocab";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import trail from "~/lib/trail-data.json";

export const headers = () => publicPageHeaders();

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: "/trail",
    name: "Trail",
    description:
      "Every host city of the Texas Branch ASM meetings since the branch's founding in 1941, and the national meetings held in Texas.",
  });
}

type Meeting = {
  season: Season;
  year: number;
  city?: string;
  virtual?: boolean;
  noMeeting?: boolean;
  note?: number;
};

// The history lives in trail-data.json (the live site's Trail page, carried over). What changes is which meetings
// have a program to read: an edition with a built program, else a program PDF in the archive.
export async function loader({ context }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [editions, programs] = await Promise.all([
    da.editions.listPublic(),
    da.documents.listByCategory("program"),
  ]);
  const hrefs: Record<string, string> = {};
  for (const d of programs) hrefs[d.slug] = `/archive/programs/${d.slug}`;
  for (const e of editions) hrefs[`${e.slug}-program`] = `/meetings/${e.slug}/program`;
  return { hrefs };
}

const meetings = trail.timeline as Meeting[];

// Host cities, built from the meeting list so the two never disagree: each city with its years, newest first.
const hostCities = (() => {
  const years = new Map<string, number[]>();
  for (const m of meetings) {
    if (!m.city) continue;
    years.set(m.city, [...(years.get(m.city) ?? []), m.year]);
  }
  return [...years.entries()]
    .map(([city, ys]) => ({ city, years: ys.sort((a, b) => b - a) }))
    .sort((a, b) => a.city.localeCompare(b.city));
})();

const NOTE_MARKS = ["", "¹", "²", "³", "⁴"];

function placeLine(m: Meeting): string {
  if (m.noMeeting) return "No meeting";
  if (m.virtual) return m.city ? `Virtual, ${m.city}` : "Virtual";
  return m.city ?? "Host city not recorded";
}

export default function Trail({ loaderData }: Route.ComponentProps) {
  const { hrefs } = loaderData;
  return (
    <Stack gap={7}>
      <Stack as="header" gap={4}>
        <Title as="h1" size={2}>
          Host cities of the Texas Branch
        </Title>
        <p className="cap-muted cap-measure">
          The Texas Branch of the American Society for Microbiology has met in {hostCities.length}{" "}
          cities since 1941.
        </p>
      </Stack>

      <Stack as="section" aria-labelledby="cities-heading">
        <Title id="cities-heading" size={4}>
          Cities
        </Title>
        <ul className="cap-grid" data-cols="4" data-gap="3">
          {hostCities.map(({ city, years }) => (
            <li key={city}>
              <article className="cap-card">
                <h3>{city}</h3>
                <Text size="small" tone="muted">
                  {years.join(", ")}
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
            const href = hrefs[`${m.season}-${m.year}-program`];
            const label = `${SEASON_LABELS[m.season]} ${m.year}`;
            return (
              <li key={`${m.season}-${m.year}`}>
                {href ? <Link to={href}>{label}</Link> : label}
                {NOTE_MARKS[m.note ?? 0]}, {placeLine(m)}
              </li>
            );
          })}
        </Stack>
        <Stack as="ul" gap={1} aria-label="Notes">
          {Object.entries(trail.notes).map(([n, note]) => (
            <li key={n}>
              <Text size="small" tone="muted">
                {NOTE_MARKS[Number(n)]} {note.text}
                {"href" in note && note.href ? (
                  <>
                    {" "}
                    (<a href={note.href}>{new URL(note.href).host}</a>)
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
