import { asc, eq, inArray } from "drizzle-orm";
import { isEmail } from "@dustinedwards/site-runtime/email";
import { normalizeName } from "./people-names";
import * as schema from "../../db/schema";
import {
  type Actor,
  type DB,
  ForbiddenError,
  can,
  firstOrNotFound,
  NotFoundError,
  isAdmin,
  ValidationError,
} from "./core";
import { EDITION_YEAR_MIN, OFFICER_SECTIONS, type OfficerSection } from "../vocab";
import { yearRange, formatYears } from "../year-range";

export interface Officer {
  role: string;
  name: string;
  affiliation: string;
  location: string;
  phone?: string;
  email?: string;
}

interface BoardMember {
  name: string;
  institution: string;
}

// A past term. name and term are optional because the record has gaps; the
// page shows a muted placeholder, never a made-up value.
export interface PastOfficer {
  term?: string;
  name?: string;
  institution?: string;
}

export interface PastOfficerTab {
  id: string;
  label: string;
  entries: PastOfficer[];
}

export interface BranchOfficersPage {
  officers: Officer[];
  board: BoardMember[];
  pastTabs: PastOfficerTab[];
}

export interface BranchOfficerInput {
  section: OfficerSection;
  role?: string | null;
  name?: string | null;
  affiliation?: string | null;
  location?: string | null;
  phone?: string | null;
  email?: string | null;
  term?: string | null;
  termStart?: number | null;
  termEnd?: number | null;
  sortOrder?: number;
}

type Row = typeof schema.branchOfficer.$inferSelect;

const optional = (v: string | null) => v ?? undefined;

/** A term as the page shows it: "2025–2027" (an en dash) from its start and end years, else the old page's text with its
 * year ranges given the same dash. A start year with no end year reads "Since 2023" for someone serving now and
 * "From 2023" on a past line, so an unknown end is never shown as a one-year term. */
export function termLabel(r: {
  term: string | null;
  termStart: number | null;
  termEnd: number | null;
  section: string | null;
}) {
  if (r.termStart === null) return optional(r.term)?.replace(/\d{4}\s*-\s*\d{2,4}/g, formatYears);
  if (r.termEnd === null) return `${r.section === "past" ? "From" : "Since"} ${r.termStart}`;
  return yearRange(r.termStart, r.termEnd);
}

function tabId(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Rows in sort order, shaped for the page. Past tabs keep the order their
// offices first appear in.
function toPage(rows: Row[]): BranchOfficersPage {
  const officers: Officer[] = [];
  const board: BoardMember[] = [];
  const tabs = new Map<string, PastOfficerTab>();
  for (const r of rows) {
    if (r.section === "officer") {
      officers.push({
        role: r.role ?? "",
        name: r.name ?? "",
        affiliation: r.affiliation ?? "",
        location: r.location ?? "",
        phone: optional(r.phone),
        email: optional(r.email),
      });
    } else if (r.section === "board") {
      board.push({ name: r.name ?? "", institution: r.affiliation ?? "" });
    } else {
      const label = r.role ?? "";
      let tab = tabs.get(label);
      if (!tab) {
        tab = { id: tabId(label), label, entries: [] };
        tabs.set(label, tab);
      }
      tab.entries.push({
        term: termLabel(r),
        name: optional(r.name),
        institution: optional(r.affiliation),
      });
    }
  }
  return { officers, board, pastTabs: [...tabs.values()] };
}

function clean(value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  return v.length > 0 ? v : null;
}

// A start year, with an end year when it is known: an officer can be serving with no end set, and an old line can have
// lost its end. A term ends on June 30 of its end year, so the end year is not before the start year. A current
// president serves two years from July 1 of an odd year (July 1, 2025 to June 30, 2027 is 2025 and 2027).
function termYears(input: BranchOfficerInput, role: string | null) {
  const termStart = input.termStart ?? null;
  const termEnd = input.termEnd ?? null;
  if (termStart === null && termEnd === null) return { termStart, termEnd };
  const year = (y: number | null) =>
    y !== null && Number.isInteger(y) && y >= EDITION_YEAR_MIN && y <= 2100;
  if (termStart === null) throw new ValidationError("A term with an end year needs a start year.");
  if (!year(termStart) || (termEnd !== null && !year(termEnd))) {
    throw new ValidationError(`A term's years are whole years from ${EDITION_YEAR_MIN}.`);
  }
  if (termEnd !== null && termEnd < termStart) {
    throw new ValidationError("A term cannot end before it starts.");
  }
  if (
    input.section === "officer" &&
    role !== null &&
    /^president$/i.test(role) &&
    (termStart % 2 === 0 || (termEnd !== null && termEnd !== termStart + 2))
  ) {
    throw new ValidationError(
      "A president serves two years, July 1 to June 30, starting in an odd year: 2025 and 2027, say.",
    );
  }
  return { termStart, termEnd };
}

function validate(input: BranchOfficerInput) {
  if (!OFFICER_SECTIONS.includes(input.section)) {
    throw new ValidationError("Choose current officer, advisory board, or past officer.");
  }
  const values = {
    section: input.section,
    role: clean(input.role),
    name: clean(input.name),
    affiliation: clean(input.affiliation),
    location: clean(input.location),
    phone: clean(input.phone),
    email: clean(input.email),
    term: clean(input.term),
    ...termYears(input, clean(input.role)),
    sortOrder: input.sortOrder ?? 0,
  };
  if (values.email && !isEmail(values.email)) {
    throw new ValidationError("Enter a valid email address, or leave it empty.");
  }
  if (values.section !== "past" && !values.name) {
    throw new ValidationError("Name is required.");
  }
  if (values.section !== "board" && !values.role) {
    throw new ValidationError("Office is required.");
  }
  return values;
}

export function createBranchOfficers(db: DB) {
  function listRows() {
    return db
      .select()
      .from(schema.branchOfficer)
      .orderBy(asc(schema.branchOfficer.sortOrder), asc(schema.branchOfficer.name));
  }

  /** Where the officers' mail reaches a line: its address while it is a current officer's. */
  const inbox = (line?: { section: string; email: string | null }) =>
    line?.section === "officer" ? line.email || null : null;

  /**
   * What only an admin changes on a line: where the officers' mail goes, and, while the line holds admin access, whose
   * line it is. Anyone else who edits the page leaves both as they are.
   */
  async function refuseAdminOnly(
    actor: Actor,
    before: Pick<Row, "id" | "section" | "email" | "name"> | undefined,
    after?: Pick<Row, "section" | "email" | "name">,
  ) {
    if (isAdmin(actor)) return;
    if (inbox(before) !== inbox(after)) {
      throw new ValidationError(
        "The officers' mail goes to a current officer's email, so only an admin adds, changes, or removes it.",
      );
    }
    const kept =
      before &&
      after?.section === before.section &&
      normalizeName(after.name ?? "") === normalizeName(before.name ?? "");
    if (!before || kept) return;
    const [access] = await db
      .select({ id: schema.officerAccess.id })
      .from(schema.officerAccess)
      .where(eq(schema.officerAccess.officerId, before.id));
    if (access) {
      throw new ValidationError(
        "This officer has access to the admin area. An admin has to switch it off first.",
      );
    }
  }

  return {
    // Public.
    async getPage(): Promise<BranchOfficersPage> {
      return toPage(await listRows());
    },

    async listAll(actor: Actor) {
      if (!can(actor, "content")) throw new ForbiddenError();
      return listRows();
    },

    async create(actor: Actor, input: BranchOfficerInput) {
      if (!can(actor, "content")) throw new ForbiddenError();
      const values = validate(input);
      await refuseAdminOnly(actor, undefined, values);
      const [created] = await db.insert(schema.branchOfficer).values(values).returning();
      return created;
    },

    async update(actor: Actor, id: string, input: BranchOfficerInput) {
      if (!can(actor, "content")) throw new ForbiddenError();
      const values = validate(input);
      const row = await firstOrNotFound(
        db
          .select({
            id: schema.branchOfficer.id,
            name: schema.branchOfficer.name,
            section: schema.branchOfficer.section,
            email: schema.branchOfficer.email,
          })
          .from(schema.branchOfficer)
          .where(eq(schema.branchOfficer.id, id)),
      );
      await refuseAdminOnly(actor, row, values);
      // A different name in this row is a different human: it does not inherit the old person's record, emails and
      // sign-in access. Matching links the person again.
      const renamed = normalizeName(row.name ?? "") !== normalizeName(values.name ?? "");
      // Access is for one person's time as a current officer. It ends for good when either does: whoever edits this page
      // may put the line back, but only an admin gives access. The two land together, so the line never changes hands
      // while the old access still stands.
      const ends = renamed || row.section !== "officer" || values.section !== "officer";
      const [saved] = await db.batch([
        db
          .update(schema.branchOfficer)
          .set(renamed ? { ...values, personId: null } : values)
          .where(eq(schema.branchOfficer.id, id))
          .returning(),
        ...(ends
          ? [db.delete(schema.officerAccess).where(eq(schema.officerAccess.officerId, id))]
          : []),
      ]);
      if (!saved[0]) throw new NotFoundError();
      return saved[0];
    },

    // The lines of a printed name that carry no school yet (an old officer list that printed only names). Rows that
    // already have a school are left alone. With apply false it only counts.
    async setMissingSchool(actor: Actor, name: string, institution: string, apply: boolean) {
      if (!can(actor, "content")) throw new ForbiddenError();
      const key = normalizeName(name);
      const rows = (await listRows()).filter(
        (r) => normalizeName(r.name ?? "") === key && !(r.affiliation ?? "").trim(),
      );
      if (apply && rows.length > 0) {
        await db
          .update(schema.branchOfficer)
          .set({ affiliation: institution.trim() })
          .where(
            inArray(
              schema.branchOfficer.id,
              rows.map((r) => r.id),
            ),
          );
      }
      return rows.map((r) => ({
        id: r.id,
        section: r.section,
        role: r.role,
        term: r.term,
      }));
    },

    async remove(actor: Actor, id: string) {
      if (!can(actor, "content")) throw new ForbiddenError();
      const [row] = await db
        .select()
        .from(schema.branchOfficer)
        .where(eq(schema.branchOfficer.id, id));
      await refuseAdminOnly(actor, row);
      await db.delete(schema.branchOfficer).where(eq(schema.branchOfficer.id, id));
      return { id };
    },
  };
}
