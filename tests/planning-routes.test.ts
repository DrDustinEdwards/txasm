import { test } from "node:test";
import assert from "node:assert/strict";
import { asRouteContext, db, EDITION, refusal, request, setUpRouteHarness } from "./route-harness";

// The three pages of a meeting's plan as the Worker calls them: who gets in, what a form does, and that registration
// income and dietary answers reach only the people the Registrations page shows them to.
setUpRouteHarness();

type Page = "planning" | "planning.budget" | "planning.venue";
const PAGES: Page[] = ["planning", "planning.budget", "planning.venue"];
const routeOf = (page: Page) => import(`../app/routes/admin.editions.$editionId.${page}.tsx`);
const args = (req: Request) =>
  ({ request: req, params: { editionId: EDITION }, context: asRouteContext() }) as never;
const path = (page: Page, search = "", ending = "") =>
  `/admin/editions/${EDITION}/${page.replace(".", "/")}${ending}${search}`;

const load = async (page: Page, who?: string, search = "") =>
  (await routeOf(page)).loader(args(request(path(page, search), who)));
// In the browser a form posts to the page's own address with .data on its end.
const post = async (page: Page, who: string, fields: Record<string, string>, search = "") =>
  (await routeOf(page)).action(
    args(
      request(path(page, search, ".data"), who, {
        method: "POST",
        body: new URLSearchParams(fields),
      }),
    ),
  );

const areas = async (list: string) => {
  const reader = (await db
    .prepare("SELECT id FROM user WHERE email = 'reader@example.com'")
    .first<{ id: string }>())!;
  await db.batch([
    db.prepare(
      "INSERT OR IGNORE INTO branch_officer (id, section, role, name, sort_order, created_at, updated_at) VALUES ('off', 'officer', 'Treasurer', 'Sample Officer', 1, 1, 1)",
    ),
    db.prepare("DELETE FROM officer_access"),
    db
      .prepare(
        "INSERT INTO officer_access (id, officer_id, user_id, areas, created_at, updated_at) VALUES ('acc', 'off', ?, ?, 1, 1)",
      )
      .bind(reader.id, list),
  ]);
};

test("the pages and their forms are closed to a visitor and to a member who runs nothing", async () => {
  for (const page of PAGES) {
    const out = await refusal(() => load(page));
    assert.ok(out && out.status >= 300 && out.status < 400, page);
    assert.equal((await refusal(() => load(page, "reader")))?.status, 403, page);
    const posted = await refusal(() => post(page, "reader", { intent: "load" }));
    assert.equal(posted?.status, 403, page);
  }
});

test("a task is added, filtered, ticked, and removed, and a form goes back to the view it came from", async () => {
  const blank = (await post("planning", "admin", { intent: "save-task", title: " " })) as {
    fieldErrors: { id: string }[];
  };
  assert.deepEqual(
    blank.fieldErrors.map((e) => e.id),
    ["title-task"],
  );
  const long = { intent: "save-task", title: "Print maps", area: "venue", note: "n".repeat(2001) };
  const refused = await post("planning", "admin", { ...long, id: "row" });
  assert.deepEqual(
    refused.fieldErrors.map((e: { id: string }) => e.id),
    ["note-row"],
  );
  const added = await post(
    "planning",
    "admin",
    { intent: "save-task", title: "Print maps", area: "venue", dueOn: "2020-01-01" },
    "?show=overdue",
  );
  assert.equal((added as Response).headers.get("location"), path("planning", "?show=overdue"));
  const shown = await load("planning", "admin", "?show=overdue");
  const task = shown.areas[0].tasks[0];
  assert.deepEqual([task.title, task.dueText, task.overdue], ["Print maps", "Jan 1, 2020", true]);
  await post("planning", "admin", { intent: "done", id: task.id, done: "on" });
  assert.equal((await load("planning", "admin")).counts.done, 1);
  await post("planning", "admin", { intent: "done", id: task.id });
  assert.equal((await load("planning", "admin")).counts.overdue, 1);
  await post("planning", "admin", { intent: "remove-task", id: task.id });
  assert.equal((await load("planning", "admin")).empty, true);
});

test("the budget reads registration income from the registrations, for the people who may see them", async () => {
  // The harness's one registration, as a $50 one paid before the ledger began.
  await db.batch([
    db.prepare("DELETE FROM registration_entry"),
    db.prepare("UPDATE registration SET total_cents = 5000, balance_cents = NULL"),
  ]);
  const seen = await load("planning.budget", "admin");
  assert.equal(seen.registration.actualText, "$50");
  assert.equal(seen.totals.income.actual, "$50");
  // Before the budget is priced, what came in and is still due is expected; a waived price is neither.
  assert.equal(seen.registration.expectedText, "$50");
  await db.prepare("UPDATE registration SET payment_status = 'waived'").run();
  assert.equal((await load("planning.budget", "admin")).registration.expectedText, "$0");
  await db.prepare("UPDATE registration SET payment_status = 'paid'").run();
  await post("planning.budget", "admin", {
    intent: "save-pricing",
    people: "120",
    registration: "75.50",
    tax: "8.25",
  });
  const priced = await load("planning.budget", "admin");
  assert.equal(priced.registration.expectedText, "$9,060");
  assert.deepEqual(priced.registration.notes, ["120 × $75.50"]);
  assert.deepEqual(priced.pricedFor, ["Priced for 120 people", "$75.50 registration", "8.25% tax"]);
  const blank = { people: "", registration: "", tax: "8.255" };
  const refused = await post("planning.budget", "admin", { intent: "save-pricing", ...blank });
  assert.match(refused.error, /percent/);

  await areas("meetings");
  const unseen = await load("planning.budget", "reader");
  assert.equal(unseen.registration.actualText, null);
  assert.equal(unseen.totals.income.actual, null);
  assert.equal((await load("planning.venue", "reader")).needs, null);
  await areas("registrations");
  assert.equal((await load("planning.budget", "reader")).registration.actualText, "$50");
  // Dietary answers are the chair's (an admin counts), as on the Registrations page; an officer is neither.
  assert.equal((await load("planning.venue", "reader")).needs.dietary, null);
  assert.ok((await load("planning.venue", "admin")).needs.dietary);
});

test("a finished save closes its own form and leaves the others open", async () => {
  const { isAddOf, openAfter } = await import("../app/components/form-layout");
  const form = (fields: Record<string, string>) => {
    const own = new FormData();
    for (const [name, value] of Object.entries(fields)) own.set(name, value);
    return own;
  };
  assert.equal(isAddOf(form({ intent: "save-room", room: "Hall A" }), "save-room"), true);
  assert.equal(isAddOf(form({ intent: "save-room", room: "Hall A" }), "save-notes"), false);
  assert.equal(isAddOf(form({ intent: "save-room", id: "r1" }), "save-room"), false);
  const open = new Set(["r1", "r2"]);
  assert.deepEqual([...openAfter(form({ intent: "save-room", id: "r1" }), open)], ["r2"]);
  assert.deepEqual([...openAfter(form({ intent: "save-room" }), open)], ["r1", "r2"]);
});

test("a meal with no headcount counts everyone registered", async () => {
  await post("planning.venue", "admin", {
    intent: "save-meal",
    name: "Friday Lunch",
    servedOn: "2027-04-02",
    servedAt: "12:30",
  });
  const { meals, needs } = await load("planning.venue", "admin");
  assert.equal(meals[0].people, needs.active);
  assert.deepEqual([meals[0].dayText, meals[0].timeText], ["Friday, April 2", "12:30 PM"]);
});
