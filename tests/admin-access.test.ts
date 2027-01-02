import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createEmailVerificationToken } from "better-auth/api";
import { personIdForEmail } from "../app/lib/data-access/people-find";
import { getDb } from "../app/db/index.server";
import {
  EDITION,
  asRouteContext,
  db,
  refusal,
  request,
  setUpRouteHarness,
  workerEnv,
} from "./route-harness";

// What a sign-in alone opens. An admin's power needs Cloudflare Access on every page, not only under /admin; without it
// they are a member with their own granted roles. ACCESS_DEV_BYPASS stands in for a request Access let through.
setUpRouteHarness();
const env = () => workerEnv as unknown as Env;
const access = (on: boolean) => {
  workerEnv.ACCESS_DEV_BYPASS = on ? "1" : "";
};
beforeEach(() => access(true));
after(() => access(true));

const post = (path: string, who: string | undefined, fields: Record<string, string>) =>
  request(path, who, { method: "POST", body: new URLSearchParams(fields) });
const at = (path: string, params: Record<string, string>, who = "admin") =>
  ({ request: request(path, who), params, context: asRouteContext() }) as never;

test("an admin opens and changes another person's abstract only through Access", async () => {
  const { loader, action } = await import("../app/routes/abstracts.$abstractId.edit");
  const params = { abstractId: "a-f" };
  const withdraw = () =>
    action({
      request: post("/abstracts/a-f/edit", "admin", { intent: "withdraw" }),
      params,
      context: asRouteContext(),
    } as never);
  access(false);
  assert.equal((await refusal(() => loader(at("/abstracts/a-f/edit", params))))?.status, 403);
  assert.equal((await refusal(withdraw))?.status, 403);
  const row = await db.prepare("SELECT status FROM abstract WHERE id = 'a-f'").first();
  assert.deepEqual(row, { status: "accepted" });
  access(true);
  const page = (await loader(at("/abstracts/a-f/edit", params))) as { editable: boolean };
  assert.equal(page.editable, true);
});

test("without Access an admin keeps the roles they were granted, and nothing else", async () => {
  const { withAccess } = await import("../app/lib/auth.server");
  const chair = { role: "chair" as const, editionId: EDITION };
  const actor = { userId: "u", grants: [{ role: "admin" as const, editionId: null }, chair] };
  assert.equal(await withAccess(request("/my/abstracts"), actor), actor);
  access(false);
  assert.deepEqual((await withAccess(request("/my/abstracts"), actor)).grants, [chair]);
});

test("the admin area, the chair's door, and a test meeting's admin page send an admin through Access", async () => {
  access(false);
  const admin = await import("../app/routes/admin");
  const chair = await import("../app/routes/chair");
  const toAccess = async (run: () => unknown) =>
    (await refusal(run))?.headers.get("Location")?.startsWith("/admin/access?next=");
  assert.equal(await toAccess(() => admin.loader(at("/admin", {}))), true);
  assert.equal(await toAccess(() => chair.loader(at("/chair", {}))), true);

  await db
    .prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, is_test, created_at, updated_at) VALUES ('ed-t', 'test-9', 'Test Nine', 'fall', 2030, 'review', 1, 1, 1)",
    )
    .run();
  const { testMeetingGuard } = await import("../app/lib/test-meeting-guard.server");
  const guard = (path: string, params: Record<string, string>) => () =>
    testMeetingGuard(at(path, params), async () => new Response("open"));
  assert.equal(await toAccess(guard("/admin/editions/ed-t", { editionId: "ed-t" })), true);
  assert.equal((await refusal(guard("/meetings/test-9", { slug: "test-9" })))?.status, 404);

  // The menu names no meeting before Access, whatever page it is asked with.
  const layout = await import("../app/routes/admin.layout");
  const menu = () => layout.loader(at("/admin/editions/ed-t", { editionId: "ed-t" }));
  const before = await menu();
  assert.deepEqual([before.isAdmin, before.meetings, before.testMeetings], [true, [], []]);
  access(true);
  assert.equal((await menu()).meetings.length, 2);
  assert.equal(
    await ((await guard("/meetings/test-9", { slug: "test-9" })()) as Response).text(),
    "open",
  );
});

test("an account action after the sign-in ended goes to sign-in", async () => {
  const { action } = await import("../app/routes/account");
  for (const intent of ["name", "revoke", "delete", "address-add", "not-now"]) {
    const answer = await refusal(() =>
      action({
        request: post("/account", undefined, { intent, name: "N" }),
        params: {},
        context: asRouteContext(),
      } as never),
    );
    assert.match(answer?.headers.get("Location") ?? "", /^\/login\?next=%2Faccount$/, intent);
  }
});

test("a name is changed on the account page alone, which keeps it short", async () => {
  const { getAuth } = await import("../app/lib/auth.server");
  const auth = await getAuth(env());
  const direct = await auth.handler(
    request("/api/auth/update-user", "reader", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:5173" },
      body: JSON.stringify({ name: "x".repeat(5000) }),
    }),
  );
  assert.equal(direct.status, 404);
  const { action } = await import("../app/routes/account");
  const saved = await action({
    request: post("/account", "reader", { intent: "name", name: "Rea Der" }),
    params: {},
    context: asRouteContext(),
  } as never);
  assert.deepEqual(saved, { nameSaved: "Name saved." });
});

test("Members rebuilds only when asked to", async () => {
  const { action } = await import("../app/routes/admin.members");
  const ask = (intent: string) =>
    action({
      request: post("/admin/members", "admin", { intent }),
      params: {},
      context: asRouteContext(),
    } as never);
  assert.deepEqual(await ask("nonsense"), { error: "Unknown action." });
  assert.match(((await ask("rebuild")) as { ok: string }).ok, /memberships written/);
});

test("a confirmed change of the sign-in address takes the person's record along", async () => {
  const { getAuth } = await import("../app/lib/auth.server");
  const { getDataAccess } = await import("../app/lib/data-access");
  const reader = (await db
    .prepare("SELECT id FROM user WHERE email = 'reader@example.com'")
    .first<{ id: string }>())!;
  await getDataAccess(env()).people.addAddress(
    { id: reader.id, email: "reader@example.com", name: "Rea Der" },
    "other@example.com",
  );
  const mine = await personIdForEmail(getDb(env()), "reader@example.com");
  assert.ok(mine);
  const token = await createEmailVerificationToken(
    workerEnv.BETTER_AUTH_SECRET as string,
    "reader@example.com",
    "moved@example.com",
    3600,
    { requestType: "change-email-verification", userId: reader.id },
  );
  const auth = await getAuth(env());
  await auth.handler(request(`/api/auth/verify-email?token=${token}`, "reader"));
  const user = await db.prepare("SELECT email FROM user WHERE id = ?").bind(reader.id).first();
  assert.deepEqual(user, { email: "moved@example.com" });
  assert.equal(await personIdForEmail(getDb(env()), "moved@example.com"), mine);
});

test("a past officer with no end year is listed by the year they started", async () => {
  Object.assign(globalThis, { React }); // the route's JSX, compiled here without the bundler's runtime import
  const { default: Page } = await import("../app/routes/branch-officers");
  const entries = [
    { term: "2015\u20132017", name: "Older" },
    { term: "From 2019", name: "Newer" },
    { name: "Undated" },
  ];
  const loaderData = {
    officers: [],
    board: [],
    pastTabs: [{ id: "p", label: "Presidents", entries }],
  };
  const html = renderToStaticMarkup(React.createElement(Page, { loaderData } as never));
  assert.deepEqual(html.match(/Older|Newer|Undated/g), ["Newer", "Older", "Undated"]);
});

// View As: the admin's session behaves as one role on one meeting (app/lib/view-as.server.ts).
const cookieOf = (who: string) => request("/", who).headers.get("cookie")!;
const viewing = (path: string, view: string, who = "admin", init: RequestInit = {}) =>
  request(path, undefined, { ...init, headers: { cookie: `${cookieOf(who)}; ${view}` } });

async function startViewing(role: string, who = "admin") {
  const { action } = await import("../app/routes/view-as");
  return action({
    request: post("/view-as", who, { intent: "start", role, editionId: EDITION }),
    params: {},
    context: asRouteContext(),
  } as never);
}

test("View As narrows an admin to a chair of the meeting, and Exit gives the admin back", async () => {
  const response = await startViewing("chair");
  assert.equal(response.headers.get("location"), `/admin/editions/${EDITION}`);
  const set = response.headers.get("set-cookie")!;
  assert.match(set, /HttpOnly; Secure; SameSite=Lax/);
  const view = set.split(";")[0]!;
  const auth = await import("../app/lib/auth.server");

  assert.ok((await auth.requireChair(viewing("/x", view), EDITION)).actor);
  assert.ok((await auth.requireRoleGiver(viewing("/x", view), EDITION)).actor);
  const refused = await refusal(() => auth.requireAdmin(viewing("/admin/settings", view)));
  assert.equal(refused?.status, 403);
  assert.equal(
    (await refusal(() => auth.requireChair(viewing("/x", view), "ed-other")))?.status,
    403,
  );
  const context = await auth.getUserContext(viewing("/x", view));
  assert.equal(context.isAdmin, false);
  assert.deepEqual(context.chairOf, [EDITION]);
  assert.equal(context.actor?.userId, context.user?.id);
  const { viewingAsLine } = await import("../app/lib/view-as-line.server");
  assert.equal(await viewingAsLine(viewing("/x", view)), "Viewing as Chair of CSV meeting");

  const { action } = await import("../app/routes/view-as");
  const exit = await action({
    request: viewing("/view-as", view, "admin", {
      method: "POST",
      body: new URLSearchParams({ intent: "exit" }),
    }),
    params: {},
    context: asRouteContext(),
  } as never);
  assert.match(exit.headers.get("set-cookie")!, /Max-Age=0/);
  assert.ok((await auth.requireAdmin(request("/admin/settings", "admin"))).actor);
});

test("View As as a member holds nothing", async () => {
  const view = (await startViewing("member")).headers.get("set-cookie")!.split(";")[0]!;
  const auth = await import("../app/lib/auth.server");
  const context = await auth.getUserContext(viewing("/x", view));
  assert.deepEqual(context.actor?.grants, []);
  assert.equal((await refusal(() => auth.requireChair(viewing("/x", view), EDITION)))?.status, 403);
});

test("only an admin through Access can start View As, and the cookie counts for that sign-in alone", async () => {
  await assert.rejects(startViewing("chair", "reader"), (error: Response) => error.status === 403);
  const view = (await startViewing("chair")).headers.get("set-cookie")!.split(";")[0]!;
  const auth = await import("../app/lib/auth.server");
  // Another session (as after signing out and in again), a changed role, and no Access: each reads as no View As.
  assert.equal((await auth.getSessionUser(viewing("/x", view, "reader")))?.viewAs, undefined);
  assert.equal(
    (await refusal(() => auth.requireChair(viewing("/x", view, "reader"), EDITION)))?.status,
    403,
  );
  const changed = view.replace("=chair.", "=judge.");
  assert.equal((await auth.getSessionUser(viewing("/x", changed)))?.viewAs, undefined);
  access(false);
  assert.equal((await auth.getSessionUser(viewing("/x", view)))?.viewAs, undefined);
  await assert.rejects(startViewing("chair"), (error: Response) => error.status === 302);
});
