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
