/**
 * Where each meeting's program can be read, by "<season>-<year>-program": an edition with a built program
 * (/meetings/<slug>/program) wins over a program PDF in the archive (/archive/programs/<slug>).
 */
export function programHrefs(
  editions: ReadonlyArray<{ slug: string }>,
  programs: ReadonlyArray<{ slug: string }>,
): Record<string, string> {
  const hrefs: Record<string, string> = {};
  for (const d of programs) hrefs[d.slug] = `/archive/programs/${d.slug}`;
  for (const e of editions) hrefs[`${e.slug}-program`] = `/meetings/${e.slug}/program`;
  return hrefs;
}

export type HostCity = { city: string; years: number[] };

/** Host cities from the meeting list, years newest first. A trailing state ("New Orleans, LA") is dropped. */
export function hostCities(
  meetings: ReadonlyArray<{ year: number; city?: string; noMeeting?: boolean }>,
): HostCity[] {
  const years = new Map<string, number[]>();
  for (const m of meetings) {
    if (!m.city || m.noMeeting) continue;
    const city = m.city.replace(/, [A-Z]{2}$/, "");
    years.set(city, [...(years.get(city) ?? []), m.year]);
  }
  return [...years.entries()]
    .map(([city, ys]) => ({ city, years: ys.sort((a, b) => b - a) }))
    .sort((a, b) => a.city.localeCompare(b.city));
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
