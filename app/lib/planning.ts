// A meeting's plan: the words, the dates and the sums its pages share. No data or server imports, so it runs on both
// sides of the boundary.
import { MEETING } from "./admin-nav-meeting";

/** The areas tasks are grouped by, in the order a meeting comes together. */
export const PLAN_AREAS = [
  "venue",
  "money",
  "speakers",
  "abstracts",
  "registration",
  "judging",
  "program",
  "food",
  "meeting",
  "after",
] as const;
export type PlanArea = (typeof PLAN_AREAS)[number];
export const PLAN_AREA_LABELS: Record<PlanArea, string> = {
  venue: "Venue",
  money: "Budget and Sponsors",
  speakers: "Speakers",
  abstracts: "Abstracts",
  registration: "Registration",
  judging: "Judging",
  program: "Program and Book",
  food: "Food",
  meeting: "At the Meeting",
  after: "After the Meeting",
};
export const isPlanArea = (value: string): value is PlanArea =>
  (PLAN_AREAS as readonly string[]).includes(value);

/** The pages of the plan itself, beside its tasks. */
const PLAN_TABS = [
  { id: "plan-budget", label: "Budget", path: "/planning/budget" },
  { id: "plan-venue", label: "Venue and Food", path: "/planning/venue" },
];

/** Every page a task can open, by the id it is stored under: the meeting's menu, and the plan's own budget and venue. */
export const PLAN_PAGES: readonly { id: string; label: string }[] = [
  ...PLAN_TABS,
  ...MEETING.filter((item) => item.id !== "overview" && item.id !== "planning"),
].map(({ id, label }) => ({ id, label }));

/** The address of a page of the plan itself, or undefined for a page of the menu. */
export function planPageHref(id: string, editionId: string): string | undefined {
  const tab = PLAN_TABS.find((t) => t.id === id);
  return tab && `/admin/editions/${editionId}${tab.path}`;
}

const DAY = 86_400_000;
const DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

/** Whether the text is a day that exists ("2027-02-30" is not one). */
export function isDay(value: string): boolean {
  if (!DAY_SHAPE.test(value)) return false;
  const at = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === value;
}

export const addDays = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

/** Whole days from one day to another: negative when `to` is the earlier. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** How far ahead "due soon" looks. */
const SOON_DAYS = 30;

type Due = { dueOn: string | null; doneAt: Date | null };
export type TaskView = "all" | "todo" | "overdue" | "soon" | "done";
export const TASK_VIEWS: readonly { id: TaskView; label: string }[] = [
  { id: "all", label: "All" },
  { id: "todo", label: "To Do" },
  { id: "overdue", label: "Overdue" },
  { id: "soon", label: `Due in ${SOON_DAYS} Days` },
  { id: "done", label: "Done" },
];

export const isOverdue = (task: Due, today: string): boolean =>
  !task.doneAt && task.dueOn !== null && task.dueOn < today;

/** Whether a task belongs in a view. Overdue tasks are not in "due soon": each open task is counted once there. */
export function inView(task: Due, view: TaskView, today: string): boolean {
  if (view === "all") return true;
  if (view === "done") return task.doneAt !== null;
  if (task.doneAt) return false;
  if (view === "overdue") return isOverdue(task, today);
  if (view === "soon") {
    return task.dueOn !== null && task.dueOn >= today && task.dueOn <= addDays(today, SOON_DAYS);
  }
  return true;
}

export function countViews(tasks: readonly Due[], today: string): Record<TaskView, number> {
  const count = (view: TaskView) => tasks.filter((task) => inView(task, view, today)).length;
  return {
    all: tasks.length,
    todo: count("todo"),
    overdue: count("overdue"),
    soon: count("soon"),
    done: count("done"),
  };
}

/** Open tasks first, then by due day (none last), then in the checklist's order. */
export function byDue<T extends Due & { sortOrder: number }>(a: T, b: T): number {
  if (!a.doneAt !== !b.doneAt) return a.doneAt ? 1 : -1;
  if (a.dueOn !== b.dueOn) return (a.dueOn ?? "9999") < (b.dueOn ?? "9999") ? -1 : 1;
  return a.sortOrder - b.sortOrder;
}

type Amounts = { expectedCents: number | null; actualCents: number | null };

/** The sums of budget lines; a line with no amount adds nothing. */
export const sumLines = (lines: readonly Amounts[]) => ({
  expected: lines.reduce((total, line) => total + (line.expectedCents ?? 0), 0),
  actual: lines.reduce((total, line) => total + (line.actualCents ?? 0), 0),
});

type Money = {
  paidCents: number;
  refundOwedCents: number;
  totalCents: number;
  status: string;
  balanceCents: number;
};

/**
 * What the meeting's registrations bring in, from the site's own records: money held less what is owed back (so a fee
 * kept after the refund date counts and one to be returned does not), what is billed, and what is still due.
 */
export function registrationIncome(rows: readonly Money[]) {
  const active = rows.filter((row) => row.status === "active");
  return {
    received: rows.reduce((total, row) => total + row.paidCents - row.refundOwedCents, 0),
    billed: active.reduce((total, row) => total + row.totalCents, 0),
    due: active.reduce((total, row) => total + row.balanceCents, 0),
  };
}

/** The parts of a plan that copy from one meeting to another. */
export const PLAN_PARTS = ["tasks", "budget", "venue", "meals"] as const;
export type PlanPart = (typeof PLAN_PARTS)[number];
export const PLAN_PART_LABELS: Record<PlanPart, string> = {
  tasks: "Tasks",
  budget: "Budget Lines",
  venue: "Venue Notes and Contacts",
  meals: "Meals",
};
