// Writes the SQL that stages the branch's membership list in member_list_entry (migration 0092), and the SQL that undoes a
// load of it. Nothing here touches a database: review the files, run the staging file through D1, then press Preview
// and Load Membership List on /admin/members (data-access/member-list.ts does the matching, against the live records).
//
//   npx tsx scripts/member-list-sql.ts <list.csv> --received 2026-12-10 --out <dir>/
//
// The CSV has a header row with the columns First, Last, Email, Membership and Affiliation, in any order (a spreadsheet
// saved as CSV). --received is the day the list came, in Central time: each line is a membership from the start of that
// day for a year, the length a registration gives (membership.ts membershipEnd). It also names the batch, so staging
// the same list twice adds nothing. Writes <out>member-list-<day>.sql and <out>member-list-<day>-undo.sql, and prints
// counts only: the list is people's personal data, and nothing of it belongs in a log.
import { readFileSync, writeFileSync } from "node:fs";
import { argv, exit } from "node:process";
import { parseCsv } from "@dustinedwards/site-runtime/csv";
import { isEmail } from "@dustinedwards/site-runtime/email";
import { fromDateTimeLocal } from "capsomer/behavior/field";
import { MEETING_ZONE } from "../app/lib/format";
import { membershipEnd } from "../app/lib/data-access/membership";
import { normalizeName } from "../app/lib/data-access/people-names";

export interface ListLine {
  given: string;
  family: string;
  email: string;
  category: string | null;
  affiliation: string | null;
}

const COLUMNS = {
  given: "first",
  family: "last",
  email: "email",
  category: "membership",
  affiliation: "affiliation",
};

// The characters Windows-1252 puts at bytes 0x80 to 0x9F, by byte: how a UTF-8 file read as Windows-1252 shows them.
const CP1252 = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008DŽ\u008F\u0090‘’“”•–—˜™š›œ\u009DžŸ";
const GARBLED = /[ÃÂâÅ][\u0080-\u00BF€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/;

/**
 * A cell whose UTF-8 was once read as Windows-1252 and saved again ("LabontÃ©", "Womanâ€™s"), put back ("Labonté",
 * "Woman’s"). The membership list arrived that way: a spreadsheet export that re-encoded it. A cell that does not decode
 * cleanly back to UTF-8 is left as it is, so a real "Ã" in a name is never changed.
 */
export function repairMojibake(value: string): string {
  if (!GARBLED.test(value)) return value;
  const bytes: number[] = [];
  for (const char of value) {
    const code = char.codePointAt(0)!;
    const high = CP1252.indexOf(char);
    if (high >= 0) bytes.push(0x80 + high);
    else if (code <= 0xff) bytes.push(code);
    else return value;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes));
  } catch {
    return value;
  }
}

/** The lines of the list's CSV text. A line with no address, or one that is not an address, is refused by name of row. */
export function readMemberListCsv(text: string): ListLine[] {
  const [header, ...records] = parseCsv(text);
  const at = Object.fromEntries(
    Object.entries(COLUMNS).map(([key, name]) => {
      const i = (header ?? []).findIndex((h) => h.trim().toLowerCase() === name);
      if (i < 0) throw new Error(`The CSV has no ${name} column.`);
      return [key, i];
    }),
  ) as Record<keyof typeof COLUMNS, number>;
  const clean = (value: string | undefined) =>
    repairMojibake((value ?? "").trim().replace(/\s+/g, " "));
  return records
    .filter((cells) => cells.some((cell) => cell.trim()))
    .map((cells, i) => {
      const line = {
        given: clean(cells[at.given]),
        family: clean(cells[at.family]),
        email: clean(cells[at.email]).toLowerCase(),
        category: clean(cells[at.category]) || null,
        affiliation: clean(cells[at.affiliation]) || null,
      };
      if (!isEmail(line.email)) throw new Error(`Row ${i + 2} has no usable email address.`);
      if (!line.given || !line.family) throw new Error(`Row ${i + 2} lacks a first or last name.`);
      return line;
    });
}

const literal = (value: string | number | null) =>
  value === null
    ? "NULL"
    : typeof value === "number"
      ? String(value)
      : `'${value.replace(/'/g, "''")}'`;

/** The staging SQL: one INSERT per 50 lines, each line kept once per batch (batch and email are unique together). */
export function stagingSql(lines: ListLine[], received: string): string {
  const startsAt = fromDateTimeLocal(`${received}T00:00`, MEETING_ZONE);
  if (!startsAt) throw new Error("--received is a day, YYYY-MM-DD.");
  const endsAt = membershipEnd(startsAt, null);
  const out = [`-- The branch's membership list received ${received}: ${lines.length} lines.`];
  for (let i = 0; i < lines.length; i += 50) {
    const values = lines
      .slice(i, i + 50)
      .map((l) =>
        [
          received,
          l.given,
          l.family,
          l.email,
          l.category,
          l.affiliation,
          startsAt.getTime(),
          endsAt.getTime(),
        ]
          .map(literal)
          .join(", "),
      );
    out.push(
      `INSERT INTO member_list_entry (batch, given_name, family_name, email, category, affiliation, starts_at, ends_at) VALUES\n(${values.join("),\n(")})\nON CONFLICT (batch, email) DO NOTHING;`,
    );
  }
  return `${out.join("\n")}\n`;
}

/**
 * The undo of a load of this batch: the addresses the load filed (while still an unproved imported contact), the people
 * it made (while nothing else points at them: a registration, an author, an officer, an award, a role, a membership, a
 * merge or an address someone proved), then the staged lines. Run it as one file; it reads no names.
 */
export function undoSql(received: string): string {
  const batch = literal(received);
  const made = `SELECT person_id FROM member_list_entry WHERE batch = ${batch} AND person_created = 1 AND person_id IS NOT NULL`;
  return `-- Undo the load of the membership list received ${received}.
DELETE FROM person_email WHERE source = 'imported' AND verified = 0 AND email IN (SELECT email FROM member_list_entry WHERE batch = ${batch} AND email_added = 1);
DELETE FROM person WHERE id IN (${made})
  AND merged_into_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM person AS other WHERE other.merged_into_id = person.id)
  AND NOT EXISTS (SELECT 1 FROM person_email WHERE person_email.person_id = person.id)
  AND NOT EXISTS (SELECT 1 FROM registration WHERE registration.person_id = person.id)
  AND NOT EXISTS (SELECT 1 FROM membership WHERE membership.person_id = person.id)
  AND NOT EXISTS (SELECT 1 FROM author WHERE author.person_id = person.id)
  AND NOT EXISTS (SELECT 1 FROM branch_officer WHERE branch_officer.person_id = person.id)
  AND NOT EXISTS (SELECT 1 FROM award_recipient WHERE award_recipient.person_id = person.id OR award_recipient.mentor_person_id = person.id)
  AND NOT EXISTS (SELECT 1 FROM meeting_role WHERE meeting_role.person_id = person.id)
  AND NOT EXISTS (SELECT 1 FROM member_list_entry WHERE member_list_entry.person_id = person.id AND member_list_entry.batch <> ${batch});
DELETE FROM member_list_entry WHERE batch = ${batch};
`;
}

function main() {
  const file = argv[2];
  const flag = (name: string) => {
    const i = argv.indexOf(name);
    return i > 0 ? argv[i + 1] : undefined;
  };
  const received = flag("--received");
  const out = flag("--out");
  if (!file || !received || !/^\d{4}-\d{2}-\d{2}$/.test(received) || !out) {
    console.error(
      "Usage: tsx scripts/member-list-sql.ts <list.csv> --received YYYY-MM-DD --out <dir>/",
    );
    exit(1);
  }
  const lines = readMemberListCsv(readFileSync(file, "utf8"));
  const emails = new Set(lines.map((l) => l.email));
  const names = new Map<string, number>();
  for (const l of lines) {
    const key = normalizeName(`${l.given} ${l.family}`);
    names.set(key, (names.get(key) ?? 0) + 1);
  }
  const dir = out.endsWith("/") ? out : `${out}/`;
  writeFileSync(`${dir}member-list-${received}.sql`, stagingSql(lines, received));
  writeFileSync(`${dir}member-list-${received}-undo.sql`, undoSql(received));
  console.log(
    JSON.stringify({
      lines: lines.length,
      distinctEmails: emails.size,
      withAffiliation: lines.filter((l) => l.affiliation).length,
      withCategory: lines.filter((l) => l.category).length,
      categories: new Set(lines.map((l) => l.category)).size,
      namesOnMoreThanOneLine: [...names.values()].filter((c) => c > 1).length,
    }),
  );
}

if (import.meta.url === `file://${argv[1]}`) main();
