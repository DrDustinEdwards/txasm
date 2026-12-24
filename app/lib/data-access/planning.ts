import { and, asc, count, eq, inArray, isNotNull, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { Invitation } from "../vocab";
import { checklistFor, commonLines } from "../planning-checklist";
import {
  type Actor,
  type DB,
  firstOrNotFound,
  ForbiddenError,
  isChair,
  NotFoundError,
  readsMeeting,
  ValidationError,
} from "./core";
import { createPlanningCopy, insertIfNone, type ListTable } from "./planning-copy";
import {
  cleanContact,
  cleanLine,
  cleanLink,
  cleanMeal,
  cleanNotes,
  cleanPricing,
  cleanRoom,
  cleanTask,
  type ContactInput,
  type LineInput,
  type LinkInput,
  type MealInput,
  type PricingInput,
  type RoomInput,
  type TaskInput,
  type VenueNotes,
} from "./planning-input";

// A meeting's plan: its tasks, budget lines, links, rooms, contacts, meals and venue notes. Everyone who may open the meeting's own
// page (readsMeeting: its chairs, an officer given Meetings or Registrations, and admins) reads and changes all of it,
// since a plan only some of its people can tick is not one. Registration money and the dietary answers are not here:
// each keeps the narrower rule of the page it comes from.

type RowTable = ListTable | typeof schema.planLink;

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

    /** A step keeps its tick when the task is saved with its words unchanged; of two with the same words, each its own. */
    async saveTask(actor: Actor, editionId: string, id: string | null, input: TaskInput) {
      mayPlan(actor, editionId);
      const { steps, ...task } = cleanTask(input);
      const [was] = id
        ? await db
            .select({ steps: schema.planTask.steps })
            .from(schema.planTask)
            .where(rowOf(schema.planTask, editionId, id))
        : [];
      const left = [...(was?.steps ?? [])];
      const kept = steps.map((title) => {
        const at = left.findIndex((step) => step.title === title);
        return { title, done: at >= 0 && left.splice(at, 1)[0]!.done };
      });
      await save(actor, schema.planTask, editionId, id, {
        ...task,
        steps: kept.length > 0 ? kept : null,
      });
    },

    /** Ticks one step in place, so two people ticking at once both count. A step that moved since the page loaded is not found. */
    async setStepDone(
      actor: Actor,
      editionId: string,
      id: string,
      step: { at: number; title: string },
      done: boolean,
    ) {
      mayPlan(actor, editionId);
      if (!Number.isInteger(step.at) || step.at < 0) throw new NotFoundError();
      const { steps } = schema.planTask;
      await firstOrNotFound(
        db
          .update(schema.planTask)
          .set({
            steps: sql`json_set(${steps}, ${`$[${step.at}].done`}, json(${done ? "true" : "false"}))`,
          })
          .where(
            and(
              rowOf(schema.planTask, editionId, id),
              sql`json_extract(${steps}, ${`$[${step.at}].title`}) = ${step.title}`,
            ),
          )
          .returning({ id: schema.planTask.id }),
      );
    },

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

    async links(actor: Actor, editionId: string) {
      mayPlan(actor, editionId);
      return db
        .select()
        .from(schema.planLink)
        .where(eq(schema.planLink.editionId, editionId))
        .orderBy(asc(schema.planLink.createdAt), asc(schema.planLink.label));
    },

    /** How many speakers and session moderators are invited, confirmed, and declined; null for a person who may not read the program. */
    async invitations(actor: Actor, editionId: string) {
      mayPlan(actor, editionId);
      if (!isChair(actor, editionId)) return null;
      const { invitedSpeaker: speaker, programSession: session } = schema;
      const [speakers, moderators] = await Promise.all([
        db
          .select({ status: speaker.invitation, n: count() })
          .from(speaker)
          .where(and(eq(speaker.editionId, editionId), isNotNull(speaker.invitation)))
          .groupBy(speaker.invitation),
        db
          .select({ status: session.moderatorInvitation, n: count() })
          .from(session)
          .where(
            and(
              eq(session.editionId, editionId),
              isNotNull(session.moderator),
              isNotNull(session.moderatorInvitation),
            ),
          )
          .groupBy(session.moderatorInvitation),
      ]);
      const tally = (rows: { status: Invitation | null; n: number }[]) =>
        Object.fromEntries(rows.map((row) => [row.status, row.n])) as Partial<
          Record<Invitation, number>
        >;
      return { speakers: tally(speakers), moderators: tally(moderators) };
    },

    /** The budget lines, and what they are priced for. */
    async budget(actor: Actor, editionId: string) {
      mayPlan(actor, editionId);
      const [lines, [plan]] = await Promise.all([
        db
          .select()
          .from(schema.planBudgetLine)
          .where(eq(schema.planBudgetLine.editionId, editionId))
          .orderBy(asc(schema.planBudgetLine.sortOrder), asc(schema.planBudgetLine.createdAt)),
        db
          .select({
            people: schema.meetingPlan.people,
            registrationCents: schema.meetingPlan.registrationCents,
            taxBps: schema.meetingPlan.taxBps,
          })
          .from(schema.meetingPlan)
          .where(eq(schema.meetingPlan.editionId, editionId)),
      ]);
      const pricing: PricingInput = plan ?? { people: null, registrationCents: null, taxBps: null };
      return { lines, pricing };
    },

    // A new line goes under the loaded ones: they are numbered from 0, and this number is past them.
    saveLine: async (actor: Actor, editionId: string, id: string | null, input: LineInput) =>
      save(actor, schema.planBudgetLine, editionId, id, {
        ...cleanLine(input),
        ...(id === null ? { sortOrder: 1000 } : {}),
      }),

    async loadLines(actor: Actor, editionId: string) {
      mayPlan(actor, editionId);
      const meeting = await db.query.edition.findFirst({ where: eq(schema.edition.id, editionId) });
      if (!meeting) throw new NotFoundError();
      const lines = commonLines(meeting.meetingStartsAt, meeting.meetingEndsAt);
      const added = await insertIfNone(db, schema.planBudgetLine, editionId, lines);
      if (added.length === 0) throw new ValidationError("This budget already has lines.");
    },

    savePricing: async (actor: Actor, editionId: string, input: PricingInput) =>
      savePlan(actor, editionId, cleanPricing(input)),

    async venue(actor: Actor, editionId: string) {
      mayPlan(actor, editionId);
      const [[plan], contacts, meals, rooms] = await Promise.all([
        db.select().from(schema.meetingPlan).where(eq(schema.meetingPlan.editionId, editionId)),
        db
          .select()
          .from(schema.planContact)
          .where(eq(schema.planContact.editionId, editionId))
          .orderBy(asc(schema.planContact.role), asc(schema.planContact.name)),
        db.select().from(schema.planMeal).where(eq(schema.planMeal.editionId, editionId)),
        db.select().from(schema.planRoom).where(eq(schema.planRoom.editionId, editionId)),
      ]);
      const notes: VenueNotes = {
        arrival: plan?.arrival ?? null,
        equipment: plan?.equipment ?? null,
        contract: plan?.contract ?? null,
      };
      // By day, then time, then name; what has no day or no time yet comes last.
      const key = (day: string | null, time: string | null, name: string) =>
        `${day ?? "9999"} ${time ?? "99"} ${name}`;
      const mealKey = (meal: (typeof meals)[number]) =>
        key(meal.servedOn, meal.servedAt, meal.name);
      const roomKey = (row: (typeof rooms)[number]) => key(row.usedOn, row.startsAt, row.room);
      return {
        notes,
        contacts,
        meals: meals.sort((a, b) => mealKey(a).localeCompare(mealKey(b))),
        rooms: rooms.sort((a, b) => roomKey(a).localeCompare(roomKey(b))),
      };
    },

    saveVenueNotes: async (actor: Actor, editionId: string, input: VenueNotes) =>
      savePlan(actor, editionId, cleanNotes(input)),

    saveRoom: async (actor: Actor, editionId: string, id: string | null, input: RoomInput) =>
      save(actor, schema.planRoom, editionId, id, cleanRoom(input)),

    saveLink: async (actor: Actor, editionId: string, id: string | null, input: LinkInput) =>
      save(actor, schema.planLink, editionId, id, cleanLink(input)),

    saveContact: async (actor: Actor, editionId: string, id: string | null, input: ContactInput) =>
      save(actor, schema.planContact, editionId, id, cleanContact(input)),

    saveMeal: async (actor: Actor, editionId: string, id: string | null, input: MealInput) =>
      save(actor, schema.planMeal, editionId, id, cleanMeal(input)),

    removeRoom: async (actor: Actor, editionId: string, id: string) =>
      remove(actor, schema.planRoom, editionId, id),
    removeLink: async (actor: Actor, editionId: string, id: string) =>
      remove(actor, schema.planLink, editionId, id),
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
