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
