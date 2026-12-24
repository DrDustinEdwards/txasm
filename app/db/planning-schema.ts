import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { PlanStep } from "../lib/planning";
import { createdAt, edition, pk, tsMs, updatedAt } from "./schema";

// A meeting's plan, for the people who run it: never public, and gone with its meeting. Days are calendar days as typed
// ("2027-04-02"), so no time zone moves them. No row names an account, so deleting one changes nothing here but a
// contact's email and phone (data-access/account.ts).

const ofEdition = () =>
  text("edition_id")
    .notNull()
    .references(() => edition.id, { onDelete: "cascade" });

/** What the plan holds once: how many people the budget is priced for, at what registration price and tax rate, and the organizers' notes on the place. */
export const meetingPlan = sqliteTable("meeting_plan", {
  editionId: text("edition_id")
    .primaryKey()
    .references(() => edition.id, { onDelete: "cascade" }),
  people: integer("people"),
  registrationCents: integer("registration_cents"),
  taxBps: integer("tax_bps"), // hundredths of a percent: 825 is 8.25%
  arrival: text("arrival"),
  equipment: text("equipment"),
  contract: text("contract"),
  updatedAt: updatedAt(),
});

/** A document kept elsewhere (a volunteer schedule, a panel outline), by name. */
export const planLink = sqliteTable(
  "plan_link",
  {
    id: pk(),
    editionId: ofEdition(),
    label: text("label").notNull(),
    url: text("url").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("ix_plan_link_edition").on(t.editionId)],
);

export const planTask = sqliteTable(
  "plan_task",
  {
    id: pk(),
    editionId: ofEdition(),
    // One of PLAN_AREAS and PLAN_PAGES (lib/planning): checked in the data layer, not by a trigger, so a list can grow
    // without a contract migration.
    area: text("area").notNull(),
    title: text("title").notNull(),
    owner: text("owner"),
    dueOn: text("due_on"),
    page: text("page"),
    note: text("note"),
    steps: text("steps", { mode: "json" }).$type<PlanStep[]>(),
    doneAt: tsMs("done_at"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("ix_plan_task_edition").on(t.editionId)],
);

export const planBudgetLine = sqliteTable(
  "plan_budget_line",
  {
    id: pk(),
    editionId: ofEdition(),
    kind: text("kind", { enum: ["income", "expense"] }).notNull(),
    // The heading the line stands under ("Friday Catering"), as typed.
    section: text("section"),
    label: text("label").notNull(),
    quantity: integer("quantity"), // null: one for each person the budget is priced for
    unitCents: integer("unit_cents"),
    taxed: integer("taxed", { mode: "boolean" }).notNull().default(false),
    actualCents: integer("actual_cents"),
    note: text("note"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("ix_plan_budget_line_edition").on(t.editionId)],
);

/** A room for a stretch of one day. Days and times are as typed, Central. */
export const planRoom = sqliteTable(
  "plan_room",
  {
    id: pk(),
    editionId: ofEdition(),
    room: text("room").notNull(),
    usedOn: text("used_on"),
    startsAt: text("starts_at"),
    endsAt: text("ends_at"),
    purpose: text("purpose"),
    note: text("note"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("ix_plan_room_edition").on(t.editionId)],
);

export const planContact = sqliteTable(
  "plan_contact",
  {
    id: pk(),
    editionId: ofEdition(),
    role: text("role").notNull(),
    name: text("name").notNull(),
    organization: text("organization"),
    email: text("email"), // lowercased
    phone: text("phone"),
    note: text("note"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("ix_plan_contact_edition").on(t.editionId)],
);

export const planMeal = sqliteTable(
  "plan_meal",
  {
    id: pk(),
    editionId: ofEdition(),
    name: text("name").notNull(),
    servedOn: text("served_on"),
    servedAt: text("served_at"), // "12:30", Central
    headcount: integer("headcount"), // null: everyone registered
    caterer: text("caterer"),
    note: text("note"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("ix_plan_meal_edition").on(t.editionId)],
);
