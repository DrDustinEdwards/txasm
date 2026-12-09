import { SEASON_LABELS, type Season } from "./vocab";
import {
  documentOnlyMeetings,
  meetingDocs,
  type MeetingDocument,
  type MeetingRef,
} from "./meeting-display";

/** How a meeting is named on the Trail: year first, so a list sorts by eye ("2008 Fall"). */
export const meetingLabel = (m: { year: number; season: Season }) =>
  `${m.year} ${SEASON_LABELS[m.season]}`;

const plural = (n: number) => `${n} ${n === 1 ? "meeting" : "meetings"}`;

/**
 * The accessible name of a city's dot on the map: the city, its meetings and the span of years, so a button heard
 * out of context still says what it opens ("Austin, 24 meetings, 1941 to 2008"; one meeting: "Waco, 1 meeting, 1950").
 */
export function cityButtonName(label: string, years: ReadonlyArray<number>): string {
  if (years.length === 0) return `${label}, no meetings`;
  const first = Math.min(...years);
  const last = Math.max(...years);
  return `${label}, ${plural(years.length)}, ${first === last ? first : `${first} to ${last}`}`;
}

/**
 * Which dots share a button on the map. Buttons are `size` px squares centered on their dots, so two whose centers are
 * closer than `size` in both directions would overlap and leave each a target smaller than `size`. The city with the most
 * meetings (then the first in the list) keeps its button and takes in each nearby city that would overlap it; a city
 * that overlaps no button keeps its own. Returns, for each button that stays, the cities it also stands for.
 */
export function clusterHits(
  spots: ReadonlyArray<{ id: string; x: number; y: number; weight: number }>,
  size: number,
): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  const leaders: Array<(typeof spots)[number]> = [];
  for (const spot of [...spots].sort((a, b) => b.weight - a.weight)) {
    const near = leaders.find(
      (l) => Math.abs(l.x - spot.x) < size && Math.abs(l.y - spot.y) < size,
    );
    if (near) groups.get(near.id)!.push(spot.id);
    else {
      leaders.push(spot);
      groups.set(spot.id, []);
    }
  }
  return groups;
}

/**
 * Where each meeting's record can be read, by "<season>-<year>": its built program (/meetings/<slug>/program), else
 * its program PDF in the archive, else its abstract book, else the meeting's abstracts page. A meeting with none has
 * no entry and shows as plain text. withProgram is the slugs that have a built program; left out, every edition counts.
 */
export function meetingHrefs(
  editions: ReadonlyArray<MeetingRef & { abstractCount?: number }>,
  documents: readonly MeetingDocument[],
  withProgram?: ReadonlySet<string>,
): Record<string, string> {
  const hrefs: Record<string, string> = {};
  const meetings = [...editions, ...documentOnlyMeetings(editions, documents)];
  const docs = meetingDocs(
    meetings,
    withProgram ?? new Set(editions.map((e) => e.slug)),
    documents,
  );
  const abstracts = new Map(editions.map((e) => [e.slug, e.abstractCount ?? 0]));
  for (const m of meetings) {
    const abstractCount = abstracts.get(m.slug) ?? 0;
    const href =
      docs[m.slug]?.program?.href ??
      docs[m.slug]?.book?.href ??
      (abstractCount > 0 ? `/meetings/${m.slug}/abstracts` : undefined);
    if (href) hrefs[m.slug] = href;
  }
  return hrefs;
}

/** Dot radius in map units: area grows with the number of meetings (9 for one, 30 at the cap). */
export function dotRadius(meetings: number): number {
  return Math.min(30, 9 + 4 * Math.sqrt(meetings));
}

const RAD = Math.PI / 180;
const [P1, P2, LAT0, LON0] = [29.5, 45.5, 37.5, -96];
const CONE_N = (Math.sin(P1 * RAD) + Math.sin(P2 * RAD)) / 2;
const CONE_C = Math.cos(P1 * RAD) ** 2 + 2 * CONE_N * Math.sin(P1 * RAD);
const rho = (lat: number) => Math.sqrt(CONE_C - 2 * CONE_N * Math.sin(lat * RAD)) / CONE_N;

/**
 * Where a place falls on the map, in the map's own units: an Albers equal-area conic projection, then the affine
 * fit (trail-geo.json) that lays it on the outline drawn for the October presentation. A new host city needs only
 * its latitude and longitude in trail-geo.json.
 */
export function projectCity(
  lat: number,
  lon: number,
  affine: ReadonlyArray<ReadonlyArray<number>>,
): [number, number] {
  const theta = CONE_N * (lon - LON0) * RAD;
  const x = rho(lat) * Math.sin(theta);
  const y = rho(LAT0) - rho(lat) * Math.cos(theta);
  const [a, b, c] = affine[0]!;
  const [d, e, f] = affine[1]!;
  return [a! * x + b! * y + c!, d! * x + e! * y + f!];
}

export const MAP_SIZE = { width: 1100, height: 920 } as const;

/** A dot's width as a share of the map's, the size its button takes so the pointer target is the dot itself. */
export const dotWidth = (radius: number): string =>
  `${((2 * radius * 100) / MAP_SIZE.width).toFixed(2)}%`;
const EDGE = 15;

/**
 * Where a city sits on the map. A place beyond the map (New Orleans, 2013) is pinned to the nearest edge and says
 * so, so the page can label it with an arrow.
 */
export function mapPoint(
  latitude: number,
  longitude: number,
  affine: ReadonlyArray<ReadonlyArray<number>>,
): { x: number; y: number; offMap: boolean } {
  const [px, py] = projectCity(latitude, longitude, affine);
  const x = Math.min(MAP_SIZE.width - EDGE, Math.max(EDGE, px));
  const y = Math.min(MAP_SIZE.height - EDGE, Math.max(EDGE, py));
  return { x, y, offMap: x !== px || y !== py };
}

/** The Trail page's own count of what the branch has done: meetings held (a year with no meeting is not one), the
 *  host cities that have had one, and the first year. Null when no meeting is recorded. */
export function summarizeTrail(
  meetings: ReadonlyArray<{ year: number; cityId: string | null; noMeeting: boolean }>,
): { meetings: number; cities: number; firstYear: number } | null {
  const held = meetings.filter((m) => !m.noMeeting);
  if (held.length === 0) return null;
  return {
    meetings: held.length,
    cities: new Set(held.map((m) => m.cityId).filter((c) => c !== null)).size,
    firstYear: Math.min(...held.map((m) => m.year)),
  };
}

export interface TrailRow {
  id: string;
  year: number;
  season: "spring" | "fall";
  cityId: string | null;
  virtual: boolean;
  noMeeting: boolean;
  note: string | null;
  noteHref: string | null;
  cityName: string | null;
  cityRegion: string | null;
}

/** An edition's "Houston, TX" as the trail's city: Texas is the default region (stored as none), others name theirs. */
function matchCity<C extends { id: string; name: string; region: string | null }>(
  text: string,
  cities: readonly C[],
): C | null {
  const [name = "", state = ""] = text.split(",").map((part) => part.trim());
  const region = !state || state.toUpperCase() === "TX" ? null : state.toLowerCase();
  return (
    cities.find(
      (c) =>
        c.name.toLowerCase() === name.toLowerCase() && (c.region?.toLowerCase() ?? null) === region,
    ) ?? null
  );
}

/**
 * The meetings the editions say were held that the trail has no row for, so a meeting needs no hand-made trail row. An
 * edition counts when it is not a draft, its end (else start) has passed and it names a city. The trail's own row for the
 * same year and season wins, so nothing is counted twice. A city is matched to a trail city by name and state ("Houston,
 * TX" is the city "Houston" with no region); with no match the meeting still counts, shown by its city text but not on
 * the map or in the meetings list. A city that says "virtual" is a virtual meeting with no host city.
 */
export function heldEditionMeetings(
  editions: ReadonlyArray<{
    id: string;
    year: number;
    season: "spring" | "fall";
    status: string;
    city: string | null;
    meetingStartsAt: Date | null;
    meetingEndsAt: Date | null;
  }>,
  trail: ReadonlyArray<{ year: number; season: string }>,
  cities: ReadonlyArray<{ id: string; name: string; region: string | null }>,
  now: Date,
): TrailRow[] {
  const has = new Set(trail.map((m) => `${m.year}-${m.season}`));
  const rows: TrailRow[] = [];
  for (const e of editions) {
    const end = e.meetingEndsAt ?? e.meetingStartsAt;
    const city = e.city?.trim();
    if (e.status === "draft" || !city || !end || end.getTime() >= now.getTime()) continue;
    if (has.has(`${e.year}-${e.season}`)) continue;
    const virtual = /virtual/i.test(city);
    const match = virtual ? null : matchCity(city, cities);
    rows.push({
      id: `edition:${e.id}`,
      year: e.year,
      season: e.season,
      cityId: match?.id ?? null,
      virtual,
      noMeeting: false,
      note: null,
      noteHref: null,
      cityName: match?.name ?? (virtual ? null : city),
      cityRegion: match?.region ?? null,
    });
  }
  return rows;
}
