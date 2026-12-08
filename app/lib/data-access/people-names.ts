// How printed names are compared: the pure part of matching people (no database).
const TITLES = new Set(["dr", "prof", "professor", "mr", "mrs", "ms", "mx"]);
const SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv", "phd", "md", "dvm", "msc", "mph"]);
// Family-name particles that stay with the family name ("de la Cruz", "van der Berg").
const PARTICLES = new Set([
  "al",
  "bin",
  "da",
  "de",
  "del",
  "della",
  "den",
  "der",
  "di",
  "dos",
  "du",
]);
PARTICLES.add("la").add("le").add("st").add("ten").add("ter").add("van").add("von");

function tokens(name: string): string[] {
  let text = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  // "Last, First" prints as "First Last".
  const comma = text.split(",");
  if (
    comma.length === 2 &&
    comma[0].trim() &&
    comma[1].trim() &&
    !SUFFIXES.has(comma[1].replace(/[^a-z]/g, ""))
  ) {
    text = `${comma[1]} ${comma[0]}`;
  }
  return text
    .replace(/[^a-z0-9\s'-]/g, " ")
    .replace(/['-]/g, "")
    .split(/\s+/)
    .filter((t) => t && !TITLES.has(t) && !SUFFIXES.has(t));
}

/** A name as compared: no accents, titles, suffixes or punctuation, lowercase, single spaces. */
export function normalizeName(name: string): string {
  return tokens(name).join(" ");
}

/** The given and family parts of a printed name, for the person record. */
export function splitPersonName(name: string): {
  givenName: string | null;
  familyName: string | null;
} {
  const raw = name
    .replace(/,?\s*(jr|sr|ii|iii|iv|ph\.?d|m\.?d|d\.?v\.?m)\.?$/i, "")
    .replace(/^(dr|prof|mr|mrs|ms)\.?\s+/i, "")
    .trim();
  const flipped = raw.split(",");
  const parts =
    flipped.length === 2 && flipped[0].trim() && flipped[1].trim()
      ? `${flipped[1].trim()} ${flipped[0].trim()}`.split(/\s+/)
      : raw.split(/\s+/);
  if (parts.length === 0 || parts[0] === "") return { givenName: null, familyName: null };
  if (parts.length === 1) return { givenName: null, familyName: parts[0] };
  let start = parts.length - 1;
  while (start > 1 && PARTICLES.has(parts[start - 1].toLowerCase())) start -= 1;
  return { givenName: parts.slice(0, start).join(" "), familyName: parts.slice(start).join(" ") };
}

/**
 * The first and last name of an author as printed. A generational suffix ("Jr.", "III") stays with the family name
 * (the author record has no field of its own for it), and a single word is a family name.
 */
export function splitAuthorName(full: string): { firstName: string; lastName: string } {
  const text = full.trim().replace(/\s+/g, " ");
  const suffix = text.match(/^(.*?)(?:,\s*|\s+)((?:jr|sr)\.?|ii|iii|iv)$/i);
  const base = suffix && suffix[1].trim() ? suffix[1].trim().replace(/,+$/, "") : text;
  const { givenName, familyName } = splitPersonName(base);
  const family = [familyName ?? "", suffix && suffix[1].trim() ? suffix[2] : ""]
    .filter(Boolean)
    .join(" ");
  return { firstName: givenName ?? "", lastName: family };
}

export function institutionKey(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|of|at)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Words that only say what kind of institution it is: leaving them out does not change which one it is.
const GENERIC_WORDS = new Set(["university", "college", "institute", "school"]);

// Two printed institutions are compatible when one is the other with generic words left out ("Texas State" and
// "Texas State University"). A place or campus name does not count as generic: "Texas A&M University" and "Texas A&M
// University-Kingsville" are different institutions. Different spellings that share no such shape ("UNT" and
// "University of North Texas") are not compatible either.
export function compatible(a: string, b: string): boolean {
  const [x, y] = [new Set(a.split(" ")), new Set(b.split(" "))];
  const [small, large] = x.size <= y.size ? [x, y] : [y, x];
  if (![...small].every((w) => large.has(w))) return false;
  return [...large].every((w) => small.has(w) || GENERIC_WORDS.has(w));
}

export function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 1) return 2;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = above;
    }
  }
  return prev[b.length];
}
