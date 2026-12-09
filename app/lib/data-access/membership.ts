import { desc, eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "../../db/schema";
import { type Actor, type DB, ForbiddenError, isAdmin, runBatch } from "./core";
import { personIdForEmail, provesIdentity, topPersonId } from "./people-find";
import { lastActive } from "./people-activity";
import { normalizeName, splitPersonName } from "./people-names";

// Membership. A member is someone who registers for a meeting or pays dues; each is a dated row. An active
// registration that is paid or no charge gives membership from the day of registration until one year after the
// meeting ends (one year after registration when the meeting has no end date). Any other state removes the row.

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
  if (!earns(reg)) return plan(db, reg, { personId: null, meetingEndsAt: null }).statements;
  const onFile = reg.personId
    ? await topPersonId(db, reg.personId)
    : await personIdForEmail(db, reg.email);
  // An address on file for a person is theirs: a registration typed with it by someone else, who has not proved it,
  // does not join that person's record or give them a membership. The registering account's own address is proved.
  if (onFile && !reg.personId && !(await registrantOwnsEmail(db, reg.registeredById, reg.email))) {
    return plan(db, reg, { personId: null, meetingEndsAt: null }, true).statements;
  }
  const [meeting] = await db
    .select({ meetingEndsAt: schema.edition.meetingEndsAt })
    .from(schema.edition)
    .where(eq(schema.edition.id, reg.editionId));
  return plan(db, reg, { personId: onFile, meetingEndsAt: meeting?.meetingEndsAt ?? null })
    .statements;
}

/** Whether this address is the sign-in address of the account that made the registration: proved by signing in. */
export async function registrantOwnsEmail(db: DB, userId: string, email: string): Promise<boolean> {
  const account = await db.query.user.findFirst({
    columns: { email: true },
    where: eq(schema.user.id, userId),
  });
  return !!account && account.email.trim().toLowerCase() === email.trim().toLowerCase();
}

/** A person's membership: the row that ends last, and whether it covers today. Null when they never were one. */
export async function membershipOf(db: DB, personId: string, now = Date.now()) {
  const [row] = await db
    .select({
      kind: schema.membership.kind,
      startsAt: schema.membership.startsAt,
      endsAt: schema.membership.endsAt,
      meeting: schema.edition.name,
    })
    .from(schema.membership)
    .leftJoin(schema.edition, eq(schema.edition.id, schema.membership.editionId))
    .where(eq(schema.membership.personId, personId))
    .orderBy(desc(schema.membership.endsAt))
    .limit(1);
  return row ? { ...row, current: row.endsAt.getTime() > now } : null;
}

export function createMemberships(db: DB) {
  return {
    /** Members, one line per person from the membership that ends last: current ones, or those that have lapsed. */
    async list(actor: Actor, options: { lapsed?: boolean } = {}, now = Date.now()) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const rows = await db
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
        .orderBy(desc(schema.membership.endsAt), desc(schema.personEmail.preferred));
      const active = await lastActive(db);
      const latest = new Map<string, (typeof rows)[number]>();
      for (const row of rows) if (!latest.has(row.personId)) latest.set(row.personId, row);
      return [...latest.values()]
        .filter((row) => row.endsAt.getTime() > now !== Boolean(options.lapsed))
        .map(({ registrationEmail, familyName, ...row }) => ({
          ...row,
          email: registrationEmail ?? row.email,
          lastActive: active.get(row.personId) ?? null,
          sortName: `${familyName ?? ""} ${row.name}`.trim().toLowerCase(),
        }))
        .sort((a, b) => a.sortName.localeCompare(b.sortName));
    },

    /**
     * Writes every registration's membership again from the registrations themselves: safe to run any number of
     * times. It also picks up a meeting whose end date changed after people registered.
     */
    async rebuild(actor: Actor): Promise<{ written: number; peopleCreated: number }> {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const [registrations, emails, people, meetings] = await Promise.all([
        db.select().from(schema.registration),
        db
          .select({ email: schema.personEmail.email, personId: schema.personEmail.personId })
          .from(schema.personEmail)
          .where(provesIdentity),
        db
          .select({ id: schema.person.id, mergedIntoId: schema.person.mergedIntoId })
          .from(schema.person),
        db
          .select({ id: schema.edition.id, meetingEndsAt: schema.edition.meetingEndsAt })
          .from(schema.edition),
      ]);
      const parent = new Map(people.map((p) => [p.id, p.mergedIntoId]));
      const top = (id: string) => {
        let current = id;
        for (let hops = 0; hops < 20 && parent.get(current); hops += 1) {
          current = parent.get(current)!;
        }
        return current;
      };
      const byEmail = new Map(emails.map((e) => [e.email, e.personId]));
      const endsAt = new Map(meetings.map((m) => [m.id, m.meetingEndsAt]));
      const statements: BatchItem<"sqlite">[] = [];
      let written = 0;
      let peopleCreated = 0;
      for (const reg of registrations) {
        const onFile = reg.personId ?? byEmail.get(reg.email) ?? null;
        const made = plan(db, reg, {
          personId: onFile ? top(onFile) : null,
          meetingEndsAt: endsAt.get(reg.editionId) ?? null,
        });
        statements.push(...made.statements);
        if (!earns(reg) || !made.personId) continue;
        written += 1;
        if (!onFile) peopleCreated += 1;
        // A second registration under the same new address joins the person just planned.
        byEmail.set(reg.email, made.personId);
      }
      for (let i = 0; i < statements.length; i += 60) {
        await runBatch(db, statements.slice(i, i + 60));
      }
      return { written, peopleCreated };
    },
  };
}
