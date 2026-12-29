import { and, desc, eq, isNotNull, ne } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "../../db/schema";
import { type Actor, type DB, ForbiddenError, can } from "./core";
import { runBatch } from "@dustinedwards/site-runtime/d1";
import { holderOfEmail, provedRow, provesIdentity, topIn, topPersonId } from "./people-find";
import { lastActive } from "./people-activity";
import { normalizeName, splitPersonName } from "./people-names";
import { inRealMeeting, isTestMeeting } from "./real-only";
import type { MembershipKind } from "../vocab";

// Membership. A member is someone who registers for a meeting or pays dues; each is a dated row. An active
// registration that is paid or no charge gives membership from the day of registration until one year after the
// meeting ends (one year after registration when the meeting has no end date). Any other state removes the row.
// A line of the branch's own membership list is one too (member-list.ts): from the day the list was received for a year.

type Registration = typeof schema.registration.$inferSelect;
export type MembershipSource = Pick<
  Registration,
  | "id"
  | "editionId"
  | "personId"
  | "registeredById"
  | "email"
  | "firstName"
  | "lastName"
  | "institution"
  | "status"
  | "paymentStatus"
  | "createdAt"
>;

const earns = (reg: Pick<Registration, "status" | "paymentStatus">) =>
  reg.status === "active" && (reg.paymentStatus === "paid" || reg.paymentStatus === "waived");

export function membershipEnd(registeredAt: Date, meetingEndsAt: Date | null): Date {
  const end = new Date(meetingEndsAt ?? registeredAt);
  end.setUTCFullYear(end.getUTCFullYear() + 1);
  return end;
}

// The statements that bring one registration's membership row in line with the registration, given the person its
// address is on file for (null creates one from the registration) and when its meeting ends.
function plan(
  db: DB,
  reg: MembershipSource,
  known: { personId: string | null; meetingEndsAt: Date | null },
  withhold = false,
): { personId: string | null; statements: BatchItem<"sqlite">[] } {
  if (withhold || !earns(reg)) {
    return {
      personId: known.personId,
      statements: [
        db.delete(schema.membership).where(eq(schema.membership.registrationId, reg.id)),
      ],
    };
  }
  const statements: BatchItem<"sqlite">[] = [];
  const personId = known.personId ?? crypto.randomUUID();
  if (!known.personId) {
    const displayName = `${reg.firstName} ${reg.lastName}`;
    statements.push(
      db.insert(schema.person).values({
        id: personId,
        displayName,
        ...splitPersonName(displayName),
        institution: reg.institution,
      }),
      db
        .insert(schema.personName)
        .values({ personId, name: displayName, normalized: normalizeName(displayName) }),
      db.insert(schema.personEmail).values({ personId, email: reg.email }),
    );
  }
  if (reg.personId !== personId) {
    statements.push(
      db.update(schema.registration).set({ personId }).where(eq(schema.registration.id, reg.id)),
    );
  }
  const row = {
    personId,
    editionId: reg.editionId,
    startsAt: reg.createdAt,
    endsAt: membershipEnd(reg.createdAt, known.meetingEndsAt),
  };
  statements.push(
    db
      .insert(schema.membership)
      .values({ ...row, kind: "registration", registrationId: reg.id })
      .onConflictDoUpdate({ target: schema.membership.registrationId, set: row }),
  );
  return { personId, statements };
}

/**
 * What to run, in the same batch as a registration's own write, so its membership follows it. Pass the registration
 * as it will be after the write. Every method that changes a registration's status or payment calls this.
 */
export async function membershipWrites(
  db: DB,
  reg: MembershipSource,
): Promise<BatchItem<"sqlite">[]> {
  // A test meeting makes no member and no person (docs/test-meeting.md).
  if (await isTestMeeting(db, reg.editionId)) return [];
  if (!earns(reg)) return plan(db, reg, { personId: null, meetingEndsAt: null }).statements;
  const held = reg.personId ? null : await holderOfEmail(db, reg.email);
  const to = attachTo(
    reg,
    held,
    held !== null && (await registrantOwnsEmail(db, reg.registeredById, reg.email)),
    held !== null && (await registrantFiledEmail(db, reg)),
  );
  if (to.withhold) return plan(db, reg, { personId: null, meetingEndsAt: null }, true).statements;
  const [meeting] = await db
    .select({ meetingEndsAt: schema.edition.meetingEndsAt })
    .from(schema.edition)
    .where(eq(schema.edition.id, reg.editionId));
  return [
    ...(to.proves ? [proveAddress(db, reg.email)] : []),
    ...(to.release ? [releaseClaim(db, reg.email)] : []),
    ...plan(db, reg, {
      personId: to.personId ? await topPersonId(db, to.personId) : null,
      meetingEndsAt: meeting?.meetingEndsAt ?? null,
    }).statements,
  ];
}

/**
 * The person a registration's membership goes to, for the write and the rebuild alike. An address on file for a
 * person is theirs, proved or only imported: a registration typed with it by someone else, who has not proved it, does
 * not join that person's record or give them a membership, and cannot file a second person under it. The registering
 * account's own address is proved by its sign-in, which also proves an imported row for it; and an account that
 * registered the person under this address before (so filed them) registers them again.
 */
function attachTo(
  reg: Pick<Registration, "personId">,
  held: { personId: string; proved: boolean; source: string } | null,
  ownsEmail: boolean,
  filedEmail: boolean,
): { personId: string | null; withhold: boolean; proves: boolean; release: boolean } {
  const none = { personId: null, withhold: false, proves: false, release: false };
  if (reg.personId) return { ...none, personId: reg.personId };
  if (!held) return none;
  if (!ownsEmail && !filedEmail) return { ...none, withhold: true };
  if (held.proved) return { ...none, personId: held.personId };
  // An imported contact is the owner's own, and signing in proves it. An address somebody typed on their own record
  // and never confirmed is only a claim: the owner's sign-in outranks it, so it is dropped and the owner gets a record.
  // Only the sign-in proves it: an account that filed the person before joins their record and proves nothing.
  if (held.source === "imported") return { ...none, personId: held.personId, proves: ownsEmail };
  return { ...none, release: true };
}

/** Whether this account already has a registration under this address that is on a person's record: it filed them. */
async function registrantFiledEmail(db: DB, reg: MembershipSource): Promise<boolean> {
  const [earlier] = await db
    .select({ id: schema.registration.id })
    .from(schema.registration)
    .where(
      and(
        eq(schema.registration.registeredById, reg.registeredById),
        eq(schema.registration.email, reg.email),
        isNotNull(schema.registration.personId),
        ne(schema.registration.id, reg.id),
      ),
    )
    .limit(1);
  return Boolean(earlier);
}

/** Drops an address somebody typed on a record and never confirmed, once the account that owns the address has proved it. */
function releaseClaim(db: DB, email: string) {
  return db
    .delete(schema.personEmail)
    .where(
      and(
        eq(schema.personEmail.email, email.trim().toLowerCase()),
        eq(schema.personEmail.source, "account"),
        eq(schema.personEmail.verified, false),
      ),
    );
}

/** Marks an imported contact row for this address as proved by its owner's sign-in. */
function proveAddress(db: DB, email: string) {
  return db
    .update(schema.personEmail)
    .set({ verified: true, source: "account" })
    .where(
      and(
        eq(schema.personEmail.email, email.trim().toLowerCase()),
        eq(schema.personEmail.source, "imported"),
        eq(schema.personEmail.verified, false),
      ),
    );
}

/** Whether this address is the sign-in address of the account that made the registration: proved by signing in. */
async function registrantOwnsEmail(db: DB, userId: string, email: string): Promise<boolean> {
  const account = await db.query.user.findFirst({
    columns: { email: true },
    where: eq(schema.user.id, userId),
  });
  return !!account && account.email.trim().toLowerCase() === email.trim().toLowerCase();
}

/**
 * The person record a registration made by this account for this address joins at once: the address's own, and only
 * when it is the registering account's sign-in address, which that account proved. Someone registering another person
 * types an address they have not proved, so it picks nothing (membershipWrites then decides, once the registration
 * earns). Registering and handing a registration to another person both ask this.
 */
export async function personOnFile(db: DB, registeredById: string, email: string) {
  if (!(await registrantOwnsEmail(db, registeredById, email))) return null;
  const [match] = await db
    .select({ personId: schema.personEmail.personId })
    .from(schema.personEmail)
    .where(and(eq(schema.personEmail.email, email), provesIdentity));
  return match?.personId ?? null;
}

/** A person's membership: the row that ends last, and whether it covers today. Null when they never were one. */
export async function membershipOf(db: DB, personId: string, now = Date.now()) {
  // A loaded line of the membership list is a membership too: kind "list", its category, no meeting.
  const [listed] = await db
    .select({
      startsAt: schema.memberListEntry.startsAt,
      endsAt: schema.memberListEntry.endsAt,
      category: schema.memberListEntry.category,
    })
    .from(schema.memberListEntry)
    .where(eq(schema.memberListEntry.personId, personId))
    .orderBy(desc(schema.memberListEntry.endsAt))
    .limit(1);
  const [registered] = await db
    .select({
      kind: schema.membership.kind,
      startsAt: schema.membership.startsAt,
      endsAt: schema.membership.endsAt,
      meeting: schema.edition.name,
    })
    .from(schema.membership)
    .leftJoin(schema.edition, eq(schema.edition.id, schema.membership.editionId))
    .where(
      and(inRealMeeting(schema.membership.editionId), eq(schema.membership.personId, personId)),
    )
    .orderBy(desc(schema.membership.endsAt))
    .limit(1);
  const fromList = listed ? { kind: "list" as const, ...listed, meeting: null } : null;
  const row =
    fromList && (!registered || fromList.endsAt > registered.endsAt)
      ? fromList
      : registered
        ? { ...registered, category: null }
        : null;
  return row
    ? {
        kind: row.kind,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        meeting: row.meeting,
        category: row.category,
        current: row.endsAt.getTime() > now,
      }
    : null;
}

export function createMemberships(db: DB) {
  return {
    /** Members, one line per person from the membership that ends last: current ones, or those that have lapsed. */
    async list(actor: Actor, options: { lapsed?: boolean } = {}, now = Date.now()) {
      const { current, lapsed } = await this.split(actor, now);
      return options.lapsed ? lapsed : current;
    },

    /** Both halves of `list` from one read of the tables: the Members page shows them together. */
    async split(actor: Actor, now = Date.now()) {
      if (!can(actor, "people")) throw new ForbiddenError();
      const registered = db
        .select({
          personId: schema.membership.personId,
          name: schema.person.displayName,
          familyName: schema.person.familyName,
          institution: schema.person.institution,
          kind: schema.membership.kind,
          meeting: schema.edition.name,
          startsAt: schema.membership.startsAt,
          endsAt: schema.membership.endsAt,
          registrationEmail: schema.registration.email,
          email: schema.personEmail.email,
        })
        .from(schema.membership)
        .innerJoin(schema.person, eq(schema.person.id, schema.membership.personId))
        .leftJoin(schema.registration, eq(schema.registration.id, schema.membership.registrationId))
        .leftJoin(schema.edition, eq(schema.edition.id, schema.membership.editionId))
        .leftJoin(schema.personEmail, eq(schema.personEmail.personId, schema.membership.personId))
        .where(inRealMeeting(schema.membership.editionId))
        .orderBy(desc(schema.membership.endsAt), desc(schema.personEmail.preferred));
      const fromList = db
        .select({
          personId: schema.person.id,
          name: schema.person.displayName,
          familyName: schema.person.familyName,
          institution: schema.person.institution,
          startsAt: schema.memberListEntry.startsAt,
          endsAt: schema.memberListEntry.endsAt,
          category: schema.memberListEntry.category,
          email: schema.memberListEntry.email,
        })
        .from(schema.memberListEntry)
        .innerJoin(schema.person, eq(schema.person.id, schema.memberListEntry.personId))
        .orderBy(desc(schema.memberListEntry.endsAt));
      const [rows, listed, active] = await Promise.all([registered, fromList, lastActive(db)]);
      type Row = Omit<(typeof rows)[number], "kind"> & {
        kind: MembershipKind;
        category: string | null;
      };
      // Each person's membership that ends last; on a tie a registration's, which names its meeting.
      const all: Row[] = [
        ...rows.map((row) => ({ ...row, category: null })),
        ...listed.map((row) => ({
          ...row,
          kind: "list" as const,
          meeting: null,
          registrationEmail: null,
        })),
      ].sort((a, b) => b.endsAt.getTime() - a.endsAt.getTime());
      const latest = new Map<string, Row>();
      for (const row of all) if (!latest.has(row.personId)) latest.set(row.personId, row);
      const people = [...latest.values()]
        .map(({ registrationEmail, familyName, ...row }) => ({
          ...row,
          email: registrationEmail ?? row.email,
          lastActive: active.get(row.personId) ?? null,
          sortName: `${familyName ?? ""} ${row.name}`.trim().toLowerCase(),
        }))
        .sort((a, b) => a.sortName.localeCompare(b.sortName));
      return {
        current: people.filter((row) => row.endsAt.getTime() > now),
        lapsed: people.filter((row) => row.endsAt.getTime() <= now),
      };
    },

    /**
     * Writes every registration's membership again from the registrations themselves: safe to run any number of
     * times. It also picks up a meeting whose end date changed after people registered.
     */
    async rebuild(actor: Actor): Promise<{ written: number; peopleCreated: number }> {
      if (!can(actor, "people")) throw new ForbiddenError();
      const [registrations, emails, accounts, people, meetings] = await Promise.all([
        db.select().from(schema.registration).where(inRealMeeting(schema.registration.editionId)),
        db
          .select({
            email: schema.personEmail.email,
            personId: schema.personEmail.personId,
            source: schema.personEmail.source,
            verified: schema.personEmail.verified,
          })
          .from(schema.personEmail),
        db.select({ id: schema.user.id, email: schema.user.email }).from(schema.user),
        db
          .select({ id: schema.person.id, mergedIntoId: schema.person.mergedIntoId })
          .from(schema.person),
        db
          .select({ id: schema.edition.id, meetingEndsAt: schema.edition.meetingEndsAt })
          .from(schema.edition),
      ]);
      const parent = new Map(people.map((p) => [p.id, p.mergedIntoId]));
      const top = (id: string) => topIn(parent, id);
      const byEmail = new Map(
        emails.map((e) => [
          e.email,
          { personId: e.personId, proved: provedRow(e), source: e.source },
        ]),
      );
      const accountEmail = new Map(accounts.map((a) => [a.id, a.email.trim().toLowerCase()]));
      // address and account of every registration already on a person's record: that account filed the person.
      const filed = new Set(
        registrations.filter((r) => r.personId).map((r) => `${r.email} ${r.registeredById}`),
      );
      const endsAt = new Map(meetings.map((m) => [m.id, m.meetingEndsAt]));
      // One registration's statements (its person, their name and address, its membership) stay in one batch: a batch
      // that fails then never leaves a person half made.
      const batches: BatchItem<"sqlite">[][] = [[]];
      let written = 0;
      let peopleCreated = 0;
      for (const reg of registrations) {
        const statements: BatchItem<"sqlite">[] = [];
        const address = reg.email.trim().toLowerCase();
        const to = attachTo(
          reg,
          byEmail.get(address) ?? null,
          accountEmail.get(reg.registeredById) === address,
          filed.has(`${reg.email} ${reg.registeredById}`),
        );
        const made = plan(
          db,
          reg,
          {
            personId: to.personId ? top(to.personId) : null,
            meetingEndsAt: endsAt.get(reg.editionId) ?? null,
          },
          to.withhold,
        );
        if (to.proves && earns(reg)) statements.push(proveAddress(db, address));
        if (to.release && earns(reg)) statements.push(releaseClaim(db, address));
        statements.push(...made.statements);
        if (batches.at(-1)!.length + statements.length > 60) batches.push([]);
        batches.at(-1)!.push(...statements);
        if (to.withhold || !earns(reg) || !made.personId) continue;
        written += 1;
        if (!to.personId) peopleCreated += 1;
        // A second registration under the same new address finds the person just planned.
        byEmail.set(address, { personId: made.personId, proved: true, source: "record" });
        filed.add(`${reg.email} ${reg.registeredById}`);
      }
      for (const batch of batches) await runBatch(db, batch);
      return { written, peopleCreated };
    },
  };
}
