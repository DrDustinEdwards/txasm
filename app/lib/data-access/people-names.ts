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
  "la",
  "le",
  "st",
  "ten",
  "ter",
  "van",
  "von",
]);

// Letters that do not split into a base letter and a mark, so stripping marks leaves them whole: written out as the
// letters people type for them.
const FOLDED: Record<string, string> = {
  ø: "o",
  ł: "l",
  đ: "d",
  ð: "d",
  ß: "ss",
  æ: "ae",
  œ: "oe",
  þ: "th",
};

/** Lowercase, with accents taken off and the letters above written plainly: the form names and places are compared in. */
function folded(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[øłđðßæœþ]/g, (c) => FOLDED[c]);
}

function tokens(name: string): string[] {
  let text = folded(name);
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
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .replace(/['-]/g, "")
    .split(/\s+/)
    .filter((t) => t && !TITLES.has(t) && !SUFFIXES.has(t));
}

/** A name as compared: no accents, titles, suffixes or punctuation, lowercase, single spaces. */
export function normalizeName(name: string): string {
  return tokens(name).join(" ");
}

/**
 * Whether two printed names are one name. Names compare by their normalized form; one with no letters or digits at all
 * (no key) compares as printed, so two such names are never taken for each other.
 */
export function sameName(a: string, b: string): boolean {
  const [x, y] = [normalizeName(a), normalizeName(b)];
  return x || y ? x === y : a.trim() === b.trim();
}

/** Who somebody is on an abstract: their proven addresses, their recorded names (normalized) and their person records. */
export interface Identity {
  emails: Set<string>;
  names: Set<string>;
  personIds: Set<string>;
}

export interface AuthorLine {
  userId: string | null;
  personId: string | null;
  email: string | null;
  firstName: string;
  lastName: string;
}

/** Whether an author line is this person's: by account, address or person record, or by name on a line with none of them. */
export function isAuthorLine(who: Identity, userId: string, line: AuthorLine): boolean {
  if (!line.userId && !line.personId && !line.email) {
    return who.names.has(normalizeName(`${line.firstName} ${line.lastName}`));
  }
  return (
    line.userId === userId ||
    (!!line.email && who.emails.has(line.email.trim().toLowerCase())) ||
    (!!line.personId && who.personIds.has(line.personId))
  );
}

/** The given and family parts of a printed name, for the person record. */
export function splitPersonName(name: string): {
  givenName: string | null;
  familyName: string | null;
} {
  const raw = name
    // A suffix stands apart from the name by a comma or a space: "Nasr" and "Hamd" end in "sr" and "md" and keep them.
    .replace(/(?:,\s*|\s+)(jr|sr|ii|iii|iv|ph\.?d|m\.?d|d\.?v\.?m)\.?$/i, "")
    .replace(/^(dr|prof|professor|mr|mrs|ms|mx)\.?\s+/i, "")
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

// Words that name an institution, and openings that name a part of one (a department, a school of a university).
const INSTITUTION_WORD =
  /\b(universit\w*|college|institut\w*|cent(?:er|re)|school|hospital|laborator\w*|academy|clinic|agrilife|polytechnic|seminary|foundation|museum)\b/i;
const UNIT_OPENING =
  /^(the\s+)?(department|dept\.?|division|section|program|programs|graduate program|school|college|faculty|institute|cent(?:er|re)|laboratory|lab|office|unit)\s+(of|for|in)\b/i;
const UNIT_INSIDE = /\b(department|dept\.?|division|laboratory|lab|program)\b/i;

// A city whose name has an institution word in it.
const CITY = /^college station$/i;

/**
 * The institution a printed affiliation names, out of a line that also prints the department, the city, the state,
 * the country and the postal code: "Department of Biology, Baylor University, Waco, TX 76798" is "Baylor
 * University". A line that prints no department opens with its institution ("Rice University, Houston, USA"); one
 * that does names it in the first part after the department. A line that names none is returned whole, so nothing
 * printed is lost, and a campus written in the same part stays ("Texas A&M University-Corpus Christi").
 *
 * A campus printed after a comma ("University of Texas, Austin") is kept only when `known` says the two parts
 * together are an institution printed elsewhere ("University of Texas at Austin"): a city is otherwise just where
 * the institution is. `isAlias` says a part is another way an institution is written ("UTMB"), which names it as
 * surely as the word "University" does.
 */
export function namedInstitution(
  printed: string | null | undefined,
  known?: (key: string) => boolean,
  isAlias?: (key: string) => boolean,
): string {
  const text = (printed ?? "").trim().replace(/[\s.;]+$/, "");
  const parts = text
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length < 2) return text;
  const isUnit = (part: string) => UNIT_OPENING.test(part) || UNIT_INSIDE.test(part);
  // The parts after the last department are where the institution is; with no department, it is the first part.
  const from = parts.map(isUnit).lastIndexOf(true) + 1;
  const named = (part: string, i: number) =>
    i >= from &&
    (INSTITUTION_WORD.test(part) || isAlias?.(institutionKey(part)) === true) &&
    !CITY.test(part);
  const at = from === 0 ? 0 : parts.findIndex(named);
  if (at < 0) return text;
  const withCampus = parts[at + 1] ? `${parts[at]}, ${parts[at + 1]}` : "";
  return withCampus && known?.(institutionKey(withCampus)) ? withCampus : parts[at];
}

export function institutionKey(value: string | null | undefined): string {
  return folded(value ?? "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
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

/** "A Torres" is an initial and a surname: far too many people to treat as one. Takes a comparable name. */
export const initialOnly = (key: string) => {
  const parts = key.split(" ");
  return parts.length === 2 && parts[0].length === 1;
};

/**
 * Whether two comparable names (normalizeName) are one name but for middle names: the same first and last word, and
 * middles that agree where both print them, an initial standing for a word that starts with it ("kit r ashby" and
 * "kit ashby", "kit rowan ashby" and "kit r ashby"). A word that can open a family name ("de", "van") is never
 * taken for a middle name, and neither name may be only an initial and a surname.
 */
export function sameButMiddle(a: string, b: string): boolean {
  if (a === b) return true;
  const [x, y] = [a.split(" "), b.split(" ")];
  if (x.length < 2 || y.length < 2 || initialOnly(a) || initialOnly(b)) return false;
  if (x[0] !== y[0] || x.at(-1) !== y.at(-1)) return false;
  const [mx, my] = [x.slice(1, -1), y.slice(1, -1)];
  if ([...mx, ...my].some((w) => PARTICLES.has(w))) return false;
  if (mx.length === 0 || my.length === 0) return true;
  if (mx.length !== my.length) return false;
  return mx.every((w, i) => {
    const v = my[i];
    return w === v || (w.length === 1 && v.startsWith(w)) || (v.length === 1 && w.startsWith(v));
  });
}
