import { and, asc, eq, inArray } from "drizzle-orm";
import { isEmail } from "@dustinedwards/site-runtime/email";
import * as schema from "../../db/schema";
import { isDay, isPlanArea, PLAN_PAGES } from "../planning";
import { checklistFor, COMMON_LINES } from "../planning-checklist";
import {
  type Actor,
  clipText,
  type DB,
  firstOrNotFound,
  ForbiddenError,
  NotFoundError,
  readsMeeting,
  ValidationError,
} from "./core";
import { createPlanningCopy, insertIfNone } from "./planning-copy";

// A meeting's plan: its tasks, budget lines, contacts, meals and venue notes. Everyone who may open the meeting's own
// page (readsMeeting: its chairs, an officer given Meetings or Registrations, and admins) reads and changes all of it,
// since a plan only some of its people can tick is not one. Registration money and the dietary answers are not here:
// each keeps the narrower rule of the page it comes from.

const NAME_MAX = 200;
const NOTE_MAX = 2000;
/** The most one line or estimate may hold, in cents: $10 million, far past any meeting, so a slip of the keys is refused. */
const AMOUNT_MAX = 1_000_000_000;

export interface TaskInput {
  area: string;
  title: string;
  owner: string | null;
  dueOn: string | null;
  page: string | null;
  note: string | null;
}
export interface LineInput {
  kind: string;
  label: string;
  expectedCents: number | null;
  actualCents: number | null;
  note: string | null;
}
export interface ContactInput {
  role: string;
  name: string;
  organization: string | null;
  email: string | null;
  phone: string | null;
  note: string | null;
}
export interface MealInput {
  name: string;
  servedOn: string | null;
  servedAt: string | null;
  headcount: number | null;
  caterer: string | null;
  note: string | null;
}
export interface VenueNotes {
  rooms: string | null;
  arrival: string | null;
  equipment: string | null;
  contract: string | null;
}

const named = (value: string, what: string) => {
  const text = clipText(value, NAME_MAX);
  if (!text) throw new ValidationError(`Enter ${what}.`);
  return text;
};
const day = (value: string | null) => {
  if (value !== null && !isDay(value)) throw new ValidationError("Enter a valid date.");
  return value;
};
const amount = (cents: number | null) => {
  if (cents !== null && (!Number.isInteger(cents) || cents < 0 || cents > AMOUNT_MAX)) {
    throw new ValidationError("Enter an amount from $0 to $10,000,000.");
  }
  return cents;
};

function cleanTask(input: TaskInput) {
  if (!isPlanArea(input.area)) throw new ValidationError("Choose an area.");
  if (input.page !== null && !PLAN_PAGES.some((page) => page.id === input.page)) {
    throw new ValidationError("Choose a page from the list.");
  }
  return {
    area: input.area,
    title: named(input.title, "the task"),
    owner: clipText(input.owner, NAME_MAX),
    dueOn: day(input.dueOn),
    page: input.page,
    note: clipText(input.note, NOTE_MAX),
  };
}

function cleanLine(input: LineInput) {
  if (input.kind !== "income" && input.kind !== "expense") {
    throw new ValidationError("Choose income or expense.");
  }
  return {
    kind: input.kind,
    label: named(input.label, "what the line is for"),
    expectedCents: amount(input.expectedCents),
    actualCents: amount(input.actualCents),
    note: clipText(input.note, NOTE_MAX),
  };
}

function cleanContact(input: ContactInput) {
  const email = clipText(input.email, NAME_MAX)?.toLowerCase() ?? null;
  if (email && !isEmail(email)) throw new ValidationError("Enter a valid email address.");
  return {
    role: named(input.role, "what they help with"),
    name: named(input.name, "a name"),
    organization: clipText(input.organization, NAME_MAX),
    email,
    phone: clipText(input.phone, 40),
    note: clipText(input.note, NOTE_MAX),
  };
}

function cleanMeal(input: MealInput) {
  const { headcount, servedAt } = input;
  if (
    headcount !== null &&
    (!Number.isInteger(headcount) || headcount < 0 || headcount > 100_000)
  ) {
    throw new ValidationError("Enter the headcount as a whole number.");
  }
  if (servedAt !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(servedAt)) {
    throw new ValidationError("Enter a valid time.");
  }
  return {
    name: named(input.name, "the meal"),
    servedOn: day(input.servedOn),
    servedAt,
    headcount,
    caterer: clipText(input.caterer, NAME_MAX),
    note: clipText(input.note, NOTE_MAX),
  };
}

type RowTable =
  | typeof schema.planTask
  | typeof schema.planBudgetLine
  | typeof schema.planContact
  | typeof schema.planMeal;

export function createPlanning(db: DB) {
  const mayPlan = (actor: Actor, editionId: string) => {
    if (!readsMeeting(actor, editionId)) throw new ForbiddenError();
  };

  // Every write names the row and its meeting together, so an id from another meeting's plan finds nothing.
  const rowOf = (table: RowTable, editionId: string, id: string) =>
    and(eq(table.id, id), eq(table.editionId, editionId));

  // Adds a row, or changes the one with this id.
  const save = async (
    actor: Actor,
    table: RowTable,
    editionId: string,
    id: string | null,
    values: Record<string, unknown>,
  ) => {
    if (!readsMeeting(actor, editionId)) throw new ForbiddenError();
    if (id === null) {
      await db.insert(table).values({ ...values, editionId } as never);
      return;
    }
    await firstOrNotFound(
      db
        .update(table)
        .set(values as never)
        .where(rowOf(table, editionId, id))
        .returning({ id: table.id }),
    );
  };

  const remove = async (actor: Actor, table: RowTable, editionId: string, id: string) => {
    if (!readsMeeting(actor, editionId)) throw new ForbiddenError();
    await db.delete(table).where(rowOf(table, editionId, id));
  };

  const savePlan = async (
    actor: Actor,
    editionId: string,
    values: Partial<typeof schema.meetingPlan.$inferInsert>,
  ) => {
    if (!readsMeeting(actor, editionId)) throw new ForbiddenError();
    await db
      .insert(schema.meetingPlan)
      .values({ ...values, editionId })
      .onConflictDoUpdate({
        target: schema.meetingPlan.editionId,
        set: { ...values, updatedAt: new Date() },
      });
  };

  return {
    ...createPlanningCopy(db),

    async tasks(actor: Actor, editionId: string) {
      mayPlan(actor, editionId);
      return db.select().from(schema.planTask).where(eq(schema.planTask.editionId, editionId));
    },

    /** Names to offer as a task's owner: who organizes the meeting, then the branch's officers and board. */
    async ownerNames(actor: Actor, editionId: string): Promise<string[]> {
      mayPlan(actor, editionId);
      const [served, officers] = await Promise.all([
        db
          .select({ name: schema.meetingRole.name })
          .from(schema.meetingRole)
          .where(
            and(
              eq(schema.meetingRole.editionId, editionId),
              inArray(schema.meetingRole.role, ["organizer", "local_host", "program_chair"]),
            ),
          )
          .orderBy(asc(schema.meetingRole.sortOrder), asc(schema.meetingRole.name)),
        db
          .select({ name: schema.branchOfficer.name })
          .from(schema.branchOfficer)
          .where(inArray(schema.branchOfficer.section, ["officer", "board"]))
          .orderBy(asc(schema.branchOfficer.sortOrder)),
      ]);
      return [...new Set([...served, ...officers].flatMap((row) => row.name || []))];
    },

    saveTask: async (actor: Actor, editionId: string, id: string | null, input: TaskInput) =>
      save(actor, schema.planTask, editionId, id, cleanTask(input)),

    async setDone(actor: Actor, editionId: string, id: string, done: boolean) {
      mayPlan(actor, editionId);
      await firstOrNotFound(
        db
          .update(schema.planTask)
          .set({ doneAt: done ? new Date() : null })
          .where(rowOf(schema.planTask, editionId, id))
          .returning({ id: schema.planTask.id }),
      );
    },

    /** Fills an empty plan with the standard checklist, each task due by the meeting's own dates. */
    async loadChecklist(actor: Actor, editionId: string) {
      mayPlan(actor, editionId);
      const meeting = await db.query.edition.findFirst({ where: eq(schema.edition.id, editionId) });
      if (!meeting) throw new NotFoundError();
      const tasks = checklistFor(meeting);
      if (!tasks) {
        throw new ValidationError(
          "Set when the meeting starts first: the due dates are worked out from it.",
        );
      }
      const added = await insertIfNone(db, schema.planTask, editionId, tasks);
      if (added.length === 0) throw new ValidationError("This plan already has tasks.");
      return { added: tasks.length };
    },

    /** The budget lines, and what registration was expected to bring in. */
    async budget(actor: Actor, editionId: string) {
      mayPlan(actor, editionId);
      const [lines, [plan]] = await Promise.all([
        db
          .select()
          .from(schema.planBudgetLine)
          .where(eq(schema.planBudgetLine.editionId, editionId))
          .orderBy(asc(schema.planBudgetLine.sortOrder), asc(schema.planBudgetLine.createdAt)),
        db
          .select({ expected: schema.meetingPlan.registrationExpectedCents })
          .from(schema.meetingPlan)
          .where(eq(schema.meetingPlan.editionId, editionId)),
      ]);
      return { lines, registrationExpectedCents: plan?.expected ?? null };
    },

    // A new line goes under the loaded ones: they are numbered from 0, and this number is past them.
    saveLine: async (actor: Actor, editionId: string, id: string | null, input: LineInput) =>
      save(actor, schema.planBudgetLine, editionId, id, {
        ...cleanLine(input),
        ...(id === null ? { sortOrder: 1000 } : {}),
      }),

    async loadLines(actor: Actor, editionId: string) {
      mayPlan(actor, editionId);
      const lines = COMMON_LINES.map((line, sortOrder) => ({ ...line, sortOrder }));
      const added = await insertIfNone(db, schema.planBudgetLine, editionId, lines);
      if (added.length === 0) throw new ValidationError("This budget already has lines.");
    },

    setRegistrationEstimate: async (actor: Actor, editionId: string, cents: number | null) =>
      savePlan(actor, editionId, { registrationExpectedCents: amount(cents) }),

    async venue(actor: Actor, editionId: string) {
      mayPlan(actor, editionId);
      const [[plan], contacts, meals] = await Promise.all([
        db.select().from(schema.meetingPlan).where(eq(schema.meetingPlan.editionId, editionId)),
        db
          .select()
          .from(schema.planContact)
          .where(eq(schema.planContact.editionId, editionId))
          .orderBy(asc(schema.planContact.role), asc(schema.planContact.name)),
        db.select().from(schema.planMeal).where(eq(schema.planMeal.editionId, editionId)),
      ]);
      const notes: VenueNotes = {
        rooms: plan?.rooms ?? null,
        arrival: plan?.arrival ?? null,
        equipment: plan?.equipment ?? null,
        contract: plan?.contract ?? null,
      };
      const when = (meal: (typeof meals)[number]) =>
        `${meal.servedOn ?? "9999"} ${meal.servedAt ?? "99"}`;
      return {
        notes,
        contacts,
        meals: meals.sort((a, b) => when(a).localeCompare(when(b)) || a.name.localeCompare(b.name)),
      };
    },

    saveVenueNotes: async (actor: Actor, editionId: string, input: VenueNotes) =>
      savePlan(actor, editionId, {
        rooms: clipText(input.rooms, NOTE_MAX),
        arrival: clipText(input.arrival, NOTE_MAX),
        equipment: clipText(input.equipment, NOTE_MAX),
        contract: clipText(input.contract, NOTE_MAX),
      }),

    saveContact: async (actor: Actor, editionId: string, id: string | null, input: ContactInput) =>
      save(actor, schema.planContact, editionId, id, cleanContact(input)),

    saveMeal: async (actor: Actor, editionId: string, id: string | null, input: MealInput) =>
      save(actor, schema.planMeal, editionId, id, cleanMeal(input)),

    removeTask: async (actor: Actor, editionId: string, id: string) =>
      remove(actor, schema.planTask, editionId, id),
    removeLine: async (actor: Actor, editionId: string, id: string) =>
      remove(actor, schema.planBudgetLine, editionId, id),
    removeContact: async (actor: Actor, editionId: string, id: string) =>
      remove(actor, schema.planContact, editionId, id),
    removeMeal: async (actor: Actor, editionId: string, id: string) =>
      remove(actor, schema.planMeal, editionId, id),
  };
}
