// Reading an awards page: one line of a recipient list to its placement, name, institution and mentor, and a whole page to
// its recipients. No data-access, no environment: scripts/import-awards.ts runs it, and a test calls it.

export interface DatasetRecipient {
  year: string;
  category?: string | null;
  placement?: string | null;
  personName: string;
  institution?: string | null;
  mentor?: string | null;
}

export function toText(html: string): string {
  return html
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#8217;|&#039;|&#39;|&rsquo;/g, "'")
    .replace(/&#8211;|&#8212;|&ndash;|&mdash;/g, "-")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

// A year heading looks like "2024-25", "2024-2025", or "1971". Categories are any
// other h3 text. Return the year string when the heading is a year, else null.
export function asYear(text: string): string | null {
  return /^\d{4}(\s*[-–]\s*\d{2,4})?$/.test(text) ? text.replace(/\s*[-–]\s*/, "-") : null;
}

// Pull placement, name, institution, and mentor out of one entry line. Handles
// "1st Place - Name, Institution (Mentor: X)" and "Name, Institution, Mentor: X"
// and "Name (Institution)". Best-effort: anything unparsed stays in personName.
export function parseEntryLine(line: string): DatasetRecipient | null {
  let text = line.trim();
  if (!text) return null;

  let placement: string | null = null;
  const place = text.match(
    /^(1st|2nd|3rd|first|second|third|honorable\s+mention)\b\s*(place)?\s*[:.\-–]*\s*/i,
  );
  if (place) {
    const map: Record<string, string> = {
      first: "1st",
      second: "2nd",
      third: "3rd",
    };
    const token = place[1].toLowerCase();
    placement = map[token] ?? place[1].replace(/\s+/g, " ");
    text = text.slice(place[0].length).trim();
  }

  let mentor: string | null = null;
  // The keyword starts a word ("Sara Ping" has no "pi" in it), and "PI" is a label only with its colon.
  const mentorMatch = text.match(
    /(?:^|[\s(,;])(?:(?:mentor|advisor)\b\s*:?|pi\b\s*:)\s*([^)]+?)\s*\)?\s*$/i,
  );
  if (mentorMatch) {
    mentor = mentorMatch[1].trim();
    text = text.slice(0, text.length - mentorMatch[0].length).trim();
  }
  text = text.replace(/[,;]\s*$/, "").trim();

  let personName = text;
  let institution: string | null = null;
  const paren = text.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  if (paren) {
    personName = paren[1].trim();
    institution = paren[2].trim();
  } else {
    const comma = text.indexOf(",");
    if (comma >= 0) {
      personName = text.slice(0, comma).trim();
      institution = text.slice(comma + 1).trim() || null;
    }
  }

  if (!personName) return null;
  // Skip footer and navigation links (social buttons, menu items) that live in
  // list items after the last year heading and would otherwise parse as a
  // trailing recipient.
  if (
    /^(facebook|twitter|x|instagram|linkedin|youtube|email|menu|home|search|contact)$/i.test(
      personName,
    )
  ) {
    return null;
  }
  return { year: "", placement, personName, institution, mentor };
}

export function parseRecipientsFromHtml(html: string): DatasetRecipient[] {
  const recipients: DatasetRecipient[] = [];
  let currentYear: string | null = null;
  let currentCategory: string | null = null;

  const blockRe = /<(h2|h3|li|p)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(html)) !== null) {
    const tag = match[1].toLowerCase();
    const text = toText(match[2]);
    if (!text) continue;
    if (tag === "h2") {
      currentYear = asYear(text) ?? currentYear;
      currentCategory = null;
      continue;
    }
    if (tag === "h3") {
      const year = asYear(text);
      if (year) {
        currentYear = year;
        currentCategory = null;
      } else {
        currentCategory = text;
      }
      continue;
    }
    // A list item or paragraph is a recipient only once a year is in scope.
    if (!currentYear) continue;
    const entry = parseEntryLine(text);
    if (!entry) continue;
    entry.year = currentYear;
    entry.category = currentCategory;
    recipients.push(entry);
  }
  return recipients;
}
