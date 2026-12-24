import { desc, eq, getTableColumns, inArray, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "../../db/schema";
import { meetingDay } from "../format";
import { addDays, daysBetween, PLAN_PART_LABELS, type PlanPart } from "../planning";
import {
  type Actor,
  type DB,
  ForbiddenError,
  NotFoundError,
  readsMeeting,
  ValidationError,
} from "./core";

type ListTable =
  | typeof schema.planTask
  | typeof schema.planBudgetLine
  | typeof schema.planContact
  | typeof schema.planMeal;

/**
 * Inserts these rows into a meeting's plan only while it has none of that kind, as one statement: two people pressing
 * Load at once, or a double click, leave one list and not two. The rows travel as one JSON parameter, so a long list
 * stays inside D1's limit of 100. Returns the new rows' ids: none when the plan already had rows.
 */
export function insertIfNone(
  db: DB,
  table: ListTable,
  editionId: string,
  rows: readonly Record<string, unknown>[],
) {
  const columns = Object.keys(getTableColumns(table));
  const now = Date.now();
  const full = rows.map((row) => ({
    ...row,
    id: crypto.randomUUID(),
    editionId,
    createdAt: now,
    updatedAt: now,
  }));
  // The paths are this schema's own, never input, in the order Drizzle names a table's columns.
  const values = sql.raw(columns.map((key) => `json_extract(value, '$.${key}')`).join(", "));
  return db
    .insert(table)
    .select(
      sql`select ${values} from json_each(${JSON.stringify(full)}) where not exists (select 1 from ${table} where ${table.editionId} = ${editionId})`,
    )
    .returning({ id: table.id });
}

// Tables are named in full: Drizzle leaves the table off a column in a one-table select, and inside this subquery a bare
// "id" would be the plan row's own.
const hasRows = (table: ListTable) =>
  sql`exists (select 1 from ${table} where ${table}.edition_id = ${schema.edition}.id)`;

export function createPlanningCopy(db: DB) {
  const plans = {
    tasks: hasRows(schema.planTask),
    budget: hasRows(schema.planBudgetLine),
    contacts: hasRows(schema.planContact),
    meals: hasRows(schema.planMeal),
    notes: sql`exists (select 1 from ${schema.meetingPlan} as p where p.edition_id = ${schema.edition}.id and coalesce(p.rooms, p.arrival, p.equipment, p.contract) is not null)`,
  };

  return {
    /** Which parts of a meeting's plan hold nothing yet, so a copy can fill them. */
    async emptyParts(actor: Actor, editionId: string): Promise<PlanPart[]> {
      if (!readsMeeting(actor, editionId)) throw new ForbiddenError();
      const [row] = await db
        .select({
          tasks: plans.tasks.mapWith(Boolean),
          budget: plans.budget.mapWith(Boolean),
          venue: sql`(${plans.contacts} or ${plans.notes})`.mapWith(Boolean),
          meals: plans.meals.mapWith(Boolean),
        })
        .from(schema.edition)
        .where(eq(schema.edition.id, editionId));
      if (!row) throw new NotFoundError();
      return (["tasks", "budget", "venue", "meals"] as const).filter((part) => !row[part]);
    },

    /** The other meetings with a plan that this person may open, newest first: what a new plan can be copied from. */
    async copySources(actor: Actor, editionId: string) {
      if (!readsMeeting(actor, editionId)) throw new ForbiddenError();
      const rows = await db
        .select({ id: schema.edition.id, name: schema.edition.name })
        .from(schema.edition)
        .where(or(plans.tasks, plans.budget, plans.contacts, plans.meals, plans.notes))
        .orderBy(desc(schema.edition.year), schema.edition.season);
      return rows.filter((row) => row.id !== editionId && readsMeeting(actor, row.id));
    },

    /**
     * Copies parts of another meeting's plan. Days move by the time between the two meetings' starts, so what was due
     * ten days before is due ten days before again; without both starts they are left blank. What belongs to the old
     * meeting stays behind: ticks, actual amounts, headcounts, and (unless asked for) who owned each task.
     */
    async copyFrom(
      actor: Actor,
      editionId: string,
      fromEditionId: string,
      parts: readonly PlanPart[],
      keepOwners: boolean,
    ) {
      if (!readsMeeting(actor, editionId)) throw new ForbiddenError();
      if (parts.length === 0) throw new ValidationError("Choose what to copy.");
      if (!fromEditionId || fromEditionId === editionId) {
        throw new ValidationError("Choose a meeting to copy from.");
      }
      if (!readsMeeting(actor, fromEditionId)) throw new ForbiddenError();
      const meetings = await db
        .select({ id: schema.edition.id, startsAt: schema.edition.meetingStartsAt })
        .from(schema.edition)
        .where(inArray(schema.edition.id, [editionId, fromEditionId]));
      if (meetings.length !== 2) throw new NotFoundError();
      const startOf = (id: string) =>
        meetingDay(meetings.find((meeting) => meeting.id === id)?.startsAt ?? null);
      const [was, is] = [startOf(fromEditionId), startOf(editionId)];
      const shift = was && is ? daysBetween(was, is) : null;
      const moved = (day: string | null) =>
        day !== null && shift !== null ? addDays(day, shift) : null;

      const wanted = new Set(parts);
      const from = <T extends ListTable>(table: T) => eq(table.editionId, fromEditionId);
      const statements: BatchItem<"sqlite">[] = [];
      const labels: string[] = [];
      const fill = (part: PlanPart, table: ListTable, rows: Record<string, unknown>[]) => {
        if (rows.length === 0) return;
        statements.push(insertIfNone(db, table, editionId, rows));
        labels.push(PLAN_PART_LABELS[part]);
      };
      if (wanted.has("tasks")) {
        const rows = await db.select().from(schema.planTask).where(from(schema.planTask));
        fill(
          "tasks",
          schema.planTask,
          rows.map((row) => ({
            ...row,
            dueOn: moved(row.dueOn),
            owner: keepOwners ? row.owner : null,
            doneAt: null,
          })),
        );
      }
      if (wanted.has("budget")) {
        const rows = await db
          .select()
          .from(schema.planBudgetLine)
          .where(from(schema.planBudgetLine));
        fill(
          "budget",
          schema.planBudgetLine,
          rows.map((row) => ({ ...row, actualCents: null })),
        );
      }
      if (wanted.has("venue")) {
        const [[plan], contacts] = await Promise.all([
          db
            .select()
            .from(schema.meetingPlan)
            .where(eq(schema.meetingPlan.editionId, fromEditionId)),
          db.select().from(schema.planContact).where(from(schema.planContact)),
        ]);
        fill("venue", schema.planContact, contacts);
        if (plan && (plan.rooms || plan.arrival || plan.equipment || plan.contract)) {
          const { rooms, arrival, equipment, contract } = plan;
          const notes = { rooms, arrival, equipment, contract };
          const target = schema.meetingPlan;
          // Notes already written here are kept: only a plan with none takes the copy.
          statements.push(
            db
              .insert(target)
              .values({ editionId, ...notes })
              .onConflictDoUpdate({
                target: target.editionId,
                set: { ...notes, updatedAt: new Date() },
                setWhere: sql`coalesce(${target.rooms}, ${target.arrival}, ${target.equipment}, ${target.contract}) is null`,
              })
              .returning({ id: target.editionId }),
          );
          if (contacts.length === 0) labels.push(PLAN_PART_LABELS.venue);
        }
      }
      if (wanted.has("meals")) {
        const rows = await db.select().from(schema.planMeal).where(from(schema.planMeal));
        fill(
          "meals",
          schema.planMeal,
          rows.map((row) => ({ ...row, servedOn: moved(row.servedOn), headcount: null })),
        );
      }
      if (statements.length === 0) {
        throw new ValidationError("That meeting's plan has none of what you chose.");
      }
      const results = (await db.batch(
        statements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]],
      )) as { id: string }[][];
      if (results.every((added) => added.length === 0)) {
        throw new ValidationError("This plan already has what you chose, so nothing was copied.");
      }
      return { shift, copied: labels };
    },
  };
}
