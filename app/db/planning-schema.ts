import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { createdAt, edition, pk, tsMs, updatedAt } from "./schema";

// A meeting's plan, for the people who run it: never public, and gone with its meeting. Days are calendar days as typed
// ("2027-04-02"), so no time zone moves them. No row names an account, so deleting one changes nothing here but a
// contact's email and phone (data-access/account.ts).

const ofEdition = () =>
  text("edition_id")
    .notNull()
    .references(() => edition.id, { onDelete: "cascade" });

/** What the plan holds once: the organizers' notes on the place, and what registration is expected to bring in. */
export const meetingPlan = sqliteTable("meeting_plan", {
  editionId: text("edition_id")
    .primaryKey()
    .references(() => edition.id, { onDelete: "cascade" }),
  registrationExpectedCents: integer("registration_expected_cents"),
  rooms: text("rooms"),
  arrival: text("arrival"),
  equipment: text("equipment"),
  contract: text("contract"),
  updatedAt: updatedAt(),
});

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
    label: text("label").notNull(),
    expectedCents: integer("expected_cents"),
    actualCents: integer("actual_cents"),
    note: text("note"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("ix_plan_budget_line_edition").on(t.editionId)],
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
