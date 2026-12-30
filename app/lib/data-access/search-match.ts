// What a visitor types into the abstract search, turned into an FTS5 MATCH expression.
const MAX_WORD_LENGTH = 40;
const MAX_SEARCH_WORDS = 8;
// The FTS5 MATCH expression for what a visitor typed: each word (letters, digits and marks of any script) quoted, as a
// prefix, all required. Quoting means no FTS5 operator or column filter in the text is ever read as one. "" is no text
// at all (no MATCH); null is text without a single word, which matches nothing.
// A hyphenated word and its closed form find each other ("non-tuberculous", "nontuberculous"). The index splits at a
// hyphen, so a hyphenated query also asks for the joined word, and a long closed word also asks for itself split in two
// adjacent words anywhere a prefix of two or more letters could end.
const COMPOUND = /[\p{L}\p{N}\p{M}]+(?:[-\u2010\u2011\u2013][\p{L}\p{N}\p{M}]+)*/gu;
const MIN_SPLIT_WORD = 8;
const MIN_HEAD = 2;
const MIN_TAIL = 4;

const prefix = (text: string) => `"${text}"*`;

function wordMatch(compound: string): string {
  const parts = compound
    .split(/[-\u2010\u2011\u2013]/)
    .slice(0, MAX_SEARCH_WORDS)
    .map((p) => p.slice(0, MAX_WORD_LENGTH));
  const forms = [prefix(parts.join(" "))];
  const [word = ""] = parts;
  if (parts.length > 1) forms.push(prefix(parts.join("")));
  else if (word.length >= MIN_SPLIT_WORD) {
    for (let at = MIN_HEAD; at <= word.length - MIN_TAIL; at++) {
      forms.push(prefix(`${word.slice(0, at)} ${word.slice(at)}`));
    }
  }
  return forms.length === 1 ? forms[0]! : `(${forms.join(" OR ")})`;
}

export function searchMatch(query: string): string | null {
  if (!query.trim()) return "";
  const words = query.match(COMPOUND);
  if (!words) return null;
  return words.slice(0, MAX_SEARCH_WORDS).map(wordMatch).join(" AND ");
}
