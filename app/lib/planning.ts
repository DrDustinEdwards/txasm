// A meeting's plan: the words, the dates and the sums its pages share. No data or server imports, so it runs on both
// sides of the boundary.
import { MEETING } from "./admin-nav-meeting";

/** The areas tasks are grouped by. The timeline is the dates everyone works to; the rest is the work itself. */
export const PLAN_AREAS = [
  "timeline",
  "setup",
  "venue",
  "food",
  "money",
  "speakers",
  "abstracts",
  "registration",
  "program",
  "meeting",
  "after",
] as const;
export type PlanArea = (typeof PLAN_AREAS)[number];
export const PLAN_AREA_LABELS: Record<PlanArea, string> = {
  timeline: "Timeline",
  setup: "Setup",
  venue: "Venue",
  food: "Food",
  money: "Budget and Sponsors",
  speakers: "Speakers and Moderators",
  abstracts: "Abstracts and Judging",
  registration: "Registration",
  program: "Program and Book",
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

/** The days a meeting runs, first to last, at most a week of them. */
export function daysFrom(start: string, end: string): string[] {
  const length = Math.min(Math.max(daysBetween(start, end), 0), 6) + 1;
  return Array.from({ length }, (_, i) => addDays(start, i));
}

/** Whole days from one day to another: negative when `to` is the earlier. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** How far ahead "due soon" looks. */
const SOON_DAYS = 30;

/** A part of a task with its own box and no owner or day: one that needs those is a task. */
export type PlanStep = { title: string; done: boolean };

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

/** What a budget line is worked out from. No quantity means one for each person the budget is priced for. */
type Line = {
  quantity: number | null;
  unitCents: number | null;
  taxed: boolean;
  actualCents: number | null;
};

/** What a line is expected to come to before tax; null until it has a price, and a number to multiply it by. */
export function lineExpected(line: Line, people: number | null): number | null {
  const quantity = line.quantity ?? people;
  return line.unitCents === null || quantity === null ? null : line.unitCents * quantity;
}

/** The sums of budget lines, with the tax due on the taxed ones; a line with no amount adds nothing. */
export function sumLines(lines: readonly Line[], people: number | null, taxBps: number | null) {
  let [subtotal, taxable, actual] = [0, 0, 0];
  for (const line of lines) {
    const expected = lineExpected(line, people) ?? 0;
    subtotal += expected;
    if (line.taxed) taxable += expected;
    actual += line.actualCents ?? 0;
  }
  const tax = Math.round((taxable * (taxBps ?? 0)) / 10_000);
  return { subtotal, tax, expected: subtotal + tax, actual };
}

/** What is left of the income after the expenses, as a whole percent of it; null when nothing came in. */
export const marginPercent = (income: number, expenses: number): number | null =>
  income > 0 ? Math.round(((income - expenses) / income) * 100) : null;

/** Lines under their headings: those with none first, then each heading where its first line stands. */
export function bySection<T extends { section: string | null }>(lines: readonly T[]) {
  const groups = new Map<string | null, T[]>([[null, []]]);
  for (const line of lines) {
    const own = groups.get(line.section);
    if (own) own.push(line);
    else groups.set(line.section, [line]);
  }
  return [...groups]
    .filter(([, own]) => own.length > 0)
    .map(([section, own]) => ({ section, lines: own }));
}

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
/** The most characters a plan's fields hold, and the most steps a task has. */
export const PLAN_LIMITS = { name: 200, note: 2000, url: 2000, phone: 40, steps: 20 } as const;

export const PLAN_PARTS = ["tasks", "budget", "venue", "rooms", "meals"] as const;
export type PlanPart = (typeof PLAN_PARTS)[number];
export const PLAN_PART_LABELS: Record<PlanPart, string> = {
  tasks: "Tasks",
  budget: "Budget",
  venue: "Venue Notes and Contacts",
  rooms: "Rooms",
  meals: "Meals",
};
