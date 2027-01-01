import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  asRouteContext,
  db,
  refusal,
  request,
  setUpRouteHarness,
  workerEnv,
} from "./route-harness";

// A test meeting is a 404 to everyone but a holder of its private link and the people who run it, on every page under a
// meeting. The guard is root.tsx's middleware (app/lib/test-meeting-guard.server.ts).
setUpRouteHarness();

const REAL = "ed-csv";
let a: { id: string; slug: string; token: string };
let b: { id: string; slug: string; token: string };
let reader = "";
const admin = { userId: "admin", grants: [{ role: "admin", editionId: null }] } as never;

// The cookie holds a digest of the token (testCookieValue), worked out here on its own so the test does not lean on it.
const digest = (token: string) =>
  createHash("sha256").update(`test-meeting:${token}`).digest("hex");
const cookieOf = (m: { id: string; token: string }) => `tm_${m.id}=${digest(m.token)}`;

// The guard's answer for a request: "open" when it called next, else the status it threw.
async function ask(
  path: string,
  params: Record<string, string>,
  init: { who?: string; cookie?: string } = {},
) {
  const { testMeetingGuard } = await import("../app/lib/test-meeting-guard.server");
  const req = request(path, init.who, init.cookie ? { headers: { cookie: init.cookie } } : {});
  // A signed-in request carries the session cookie; a link cookie is added beside it.
  if (init.who && init.cookie)
    req.headers.set("cookie", `${req.headers.get("cookie")}; ${init.cookie}`);
  let reached = false;
  const next = async () => {
    reached = true;
    return new Response("page");
  };
  const gone = await refusal(() =>
    testMeetingGuard({ request: req, params, context: asRouteContext() } as never, next as never),
  );
  return gone ? gone.status : reached ? "open" : "none";
}

// Seeded on first use: the harness's own set-up has run by then.
let seeded: Promise<void> | undefined;
const seed = () => (seeded ??= seedAll());
async function seedAll() {
  const { getDataAccess } = await import("../app/lib/data-access");
  const da = getDataAccess(workerEnv as unknown as Env);
  const make = async () => {
    const row = await da.testMeetings.create(admin);
    return { id: row.id, slug: row.slug, token: row.testToken ?? "" };
  };
  a = await make();
  b = await make();
  reader = (await db
    .prepare("SELECT id FROM user WHERE email = 'reader@example.com'")
    .first<{ id: string }>())!.id;
  // One abstract, one registration and one review assignment inside test meeting A.
  await db.batch([
    db
      .prepare(
        "INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES ('ta', ?, ?, 'T', 'submitted', 1, 1)",
      )
      .bind(a.id, reader),
    db
      .prepare(
        "INSERT INTO review_assignment (id, edition_id, abstract_id, reviewer_id, assigned_at, created_at) VALUES ('tas', ?, 'ta', ?, 1, 1)",
      )
      .bind(a.id, reader),
  ]);
  const fee = await db
    .prepare("SELECT id FROM registration_category WHERE edition_id = ? LIMIT 1")
    .bind(a.id)
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, email, total_cents, created_at, updated_at) VALUES ('tr', ?, ?, ?, 'x', 'T', 'R', 't@example.com', 0, 1, 1)",
    )
    .bind(a.id, reader, fee!.id)
    .run();
}

// Every way a request names a meeting, with a path under it.
const named = () =>
  [
    ["/meetings/" + a.slug, { slug: a.slug }],
    ["/meetings/" + a.slug + "/register", { slug: a.slug }],
    ["/meetings/" + a.slug + "/register/payment", { slug: a.slug }],
    ["/meetings/" + a.slug + "/abstracts", { slug: a.slug }],
    ["/meetings/" + a.slug + "/abstracts/1", { slug: a.slug, ref: "1" }],
    ["/meetings/" + a.slug + "/program", { slug: a.slug }],
    ["/submit/" + a.slug, { slug: a.slug }],
    ["/certificates/" + a.id + "/attendance", { editionId: a.id, kind: "attendance" }],
    ["/admin/editions/" + a.id + "/registrations", { editionId: a.id }],
    ["/abstracts/ta/edit", { abstractId: "ta" }],
    ["/registrations/tr/receipt", { registrationId: "tr" }],
    ["/my/registrations/tr/change", { registrationId: "tr" }],
    ["/review/tas", { assignmentId: "tas" }],
  ] as const;

test("a test meeting answers 404 on every page under it to anyone without its link or rights", async () => {
  await seed();
  for (const [path, params] of named()) {
    assert.equal(await ask(path, { ...params }), 404, `${path} signed out`);
    assert.equal(await ask(path, { ...params }, { who: "reader" }), 404, `${path} signed in`);
  }
});

test("the link's cookie opens that meeting's pages, and only that meeting's", async () => {
  await seed();
  for (const [path, params] of named()) {
    assert.equal(await ask(path, { ...params }, { cookie: cookieOf(a) }), "open", path);
    // Meeting B's cookie, or A's token under B's name, is no key to A.
    assert.equal(
      await ask(path, { ...params }, { cookie: cookieOf(b) }),
      404,
      `${path} with B's cookie`,
    );
    assert.equal(
      await ask(path, { ...params }, { cookie: `tm_${a.id}=${digest(b.token)}` }),
      404,
      `${path} with B's token`,
    );
  }
});

test("people who run the meeting or hold a role in it open it without the link; a chair of another meeting does not", async () => {
  await seed();
  assert.equal(await ask("/meetings/" + a.slug, { slug: a.slug }, { who: "admin" }), "open");
  const { getDataAccess } = await import("../app/lib/data-access");
  const da = getDataAccess(workerEnv as unknown as Env);
  const chairOfA = { userId: "c", grants: [{ role: "chair", editionId: a.id }] } as never;
  const chairOfB = { userId: "c", grants: [{ role: "chair", editionId: b.id }] } as never;
  const officer = { userId: "o", grants: [], areas: ["registrations"] } as never;
  const reviewer = { userId: "r", grants: [{ role: "reviewer", editionId: a.id }] } as never;
  assert.equal(da.testMeetings.mayEnter(chairOfA, a.id), true);
  assert.equal(da.testMeetings.mayEnter(chairOfB, a.id), false);
  assert.equal(da.testMeetings.mayEnter(officer, a.id), true);
  assert.equal(da.testMeetings.mayEnter(reviewer, a.id), true);
  assert.equal(da.testMeetings.mayEnter(reviewer, b.id), false);
  assert.equal(da.testMeetings.mayEnter({ userId: "x", grants: [] } as never, a.id), false);
});

test("a real meeting is open to everyone and a page that names none is left alone", async () => {
  await seed();
  assert.equal(await ask("/meetings/csv-2027", { slug: "csv-2027" }), "open");
  assert.equal(await ask("/meetings/nothing", { slug: "nothing" }), "open");
  assert.equal(await ask("/meetings", {}), "open");
});

test("an open page of a test meeting is kept out of caches, referrers and search", async () => {
  await seed();
  const { testMeetingGuard } = await import("../app/lib/test-meeting-guard.server");
  const response = (await testMeetingGuard(
    {
      request: request("/meetings/" + a.slug, undefined, { headers: { cookie: cookieOf(a) } }),
      params: { slug: a.slug },
      context: asRouteContext(),
    } as never,
    (async () => new Response("page")) as never,
  )) as Response;
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal(response.headers.get("Referrer-Policy"), "same-origin");
  assert.equal(response.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.equal(response.headers.get("Cloudflare-CDN-Cache-Control"), "no-store");
  const denied = await refusal(() =>
    testMeetingGuard(
      {
        request: request("/meetings/" + a.slug),
        params: { slug: a.slug },
        context: asRouteContext(),
      } as never,
      (async () => new Response("page")) as never,
    ),
  );
  assert.equal(denied?.headers.get("Cache-Control"), "private, no-store");
});

test("the link sets one HttpOnly Secure cookie and moves on with the token gone from the address", async () => {
  await seed();
  const { loader } = await import("../app/routes/test-meeting.$slug.$token");
  const response = (await loader({
    request: request(`/test-meeting/${a.slug}/${a.token}`),
    params: { slug: a.slug, token: a.token },
    context: asRouteContext(),
  } as never)) as Response;
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("Location"), `/meetings/${a.slug}`);
  const cookie = response.headers.get("Set-Cookie") ?? "";
  assert.ok(cookie.startsWith(`tm_${a.id}=${digest(a.token)};`));
  // The token itself is not in the cookie, and presented as one it opens nothing.
  assert.ok(!cookie.includes(a.token));
  assert.equal(
    await ask("/meetings/" + a.slug, { slug: a.slug }, { cookie: `tm_${a.id}=${a.token}` }),
    404,
  );
  for (const part of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/"])
    assert.ok(cookie.includes(part), part);
  assert.equal(response.headers.get("Referrer-Policy"), "same-origin");
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.ok(!(response.headers.get("Location") ?? "").includes(a.token));
});

test("a wrong token, another meeting's token and a real meeting's address are all 404", async () => {
  await seed();
  const { loader } = await import("../app/routes/test-meeting.$slug.$token");
  const status = async (slug: string, token: string) =>
    (
      await refusal(() =>
        loader({
          request: request(`/test-meeting/${slug}/${token}`),
          params: { slug, token },
          context: asRouteContext(),
        } as never),
      )
    )?.status;
  assert.equal(await status(a.slug, "wrong"), 404);
  assert.equal(await status(a.slug, b.token), 404);
  assert.equal(await status("csv-2027", a.token), 404);
  assert.equal(await status(a.slug, ""), 404);
});

test("Make a New Link ends the old link and every cookie made from it", async () => {
  await seed();
  const { getDataAccess } = await import("../app/lib/data-access");
  const da = getDataAccess(workerEnv as unknown as Env);
  const old = b.token;
  assert.equal(await ask("/meetings/" + b.slug, { slug: b.slug }, { cookie: cookieOf(b) }), "open");
  const fresh = await da.testMeetings.renewToken(admin, b.id);
  assert.notEqual(fresh, old);
  assert.equal(
    await ask("/meetings/" + b.slug, { slug: b.slug }, { cookie: `tm_${b.id}=${digest(old)}` }),
    404,
  );
  assert.equal(await da.testMeetings.openLink(b.slug, old), null);
  assert.deepEqual(await da.testMeetings.openLink(b.slug, fresh), { id: b.id, slug: b.slug });
  assert.equal(
    await ask("/meetings/" + b.slug, { slug: b.slug }, { cookie: `tm_${b.id}=${digest(fresh)}` }),
    "open",
  );
  // Only an admin makes one, and only for a test meeting.
  await assert.rejects(
    da.testMeetings.renewToken({ userId: "x", grants: [] } as never, b.id),
    /forbidden/,
  );
  await assert.rejects(da.testMeetings.renewToken(admin, REAL), /test meeting/);
});

test("a token is 128 random bits and is compared in constant time", async () => {
  await seed();
  const { newTestToken } = await import("../app/lib/data-access/test-meetings");
  const seen = new Set(Array.from({ length: 50 }, newTestToken));
  assert.equal(seen.size, 50);
  for (const token of seen) assert.match(token, /^[A-Za-z0-9_-]{22}$/);
  const source = readFileSync("app/lib/data-access/test-meetings.ts", "utf8");
  assert.match(source, /safeEqual\(/);
  assert.doesNotMatch(source, /testToken\s*===|===\s*row\.testToken/);
});

// A route-coverage test, as the admin-nav one is: every route under a meeting names it by a parameter the guard reads.
test("every route that names a meeting does so by a parameter the guard resolves, and the guard is root's middleware", async () => {
  await seed();
  const { default: routes } = await import("../app/routes");
  type Entry = { path?: string; file: string; children?: Entry[] };
  const flatten = (entries: Entry[], base: string): { path: string; file: string }[] =>
    entries.flatMap((entry) => {
      const here = entry.path === undefined ? base : [base, entry.path].filter(Boolean).join("/");
      const self = entry.path === undefined ? [] : [{ path: here, file: entry.file }];
      return [...self, ...flatten(entry.children ?? [], here)];
    });
  const found = flatten(routes as unknown as Entry[], "");
  const { MEETING_PARAMS } = await import("../app/lib/test-meeting-access");
  // A dynamic segment that is not a meeting: each is decided here, so a new one cannot slip in unread.
  const NOT_A_MEETING = new Set([
    "category", // /archive/:category: a document category
    "page", // /:page: a Carrel page
    "ref", // under /meetings/:slug: an abstract's number, and the slug names the meeting
    "categoryId", // under /admin/editions/:editionId
    "id", // /admin/people/:id
    "recipientId", // /admin/awards/:slug/recipients/:recipientId: an award recipient, edited by admins only
    "officerId", // /admin/officers/:officerId: an officer
    "documentId", // /admin/documents/:documentId: a document, edited by admins only
    "provider", // /api/payments/:provider/webhook: the provider's own call, let in by its signature
    "token", // the private link itself
    "kind", // /certificates/:editionId/:kind: which certificate, and editionId names the meeting
  ]);
  const params = (path: string) => [...path.matchAll(/:(\w+)/g)].map((m) => m[1]);
  for (const { path, file } of found) {
    for (const name of params(path)) {
      const meets = (MEETING_PARAMS as readonly string[]).includes(name);
      assert.ok(
        meets || NOT_A_MEETING.has(name),
        `${path} (${file}) has :${name}, which names neither a meeting nor a known other thing`,
      );
    }
  }
  const named = found.filter(({ path }) =>
    params(path).some((p) => (MEETING_PARAMS as readonly string[]).includes(p)),
  );
  assert.ok(named.length >= 40, "the meeting routes are found");
  // The routes under /meetings/:slug and the member pages named for a meeting are all among them.
  for (const prefix of [
    "meetings/:slug",
    "submit/:slug",
    "admin/editions/:editionId",
    "certificates/:editionId",
  ]) {
    assert.ok(
      found.some(({ path }) => path.startsWith(prefix)),
      prefix,
    );
    for (const { path } of found.filter(({ path }) => path.startsWith(prefix))) {
      assert.ok(
        named.some((n) => n.path === path),
        `${path} is guarded`,
      );
    }
  }
  const root = readFileSync("app/root.tsx", "utf8");
  assert.match(root, /export const middleware[^=]*=\s*\[siteSettings, testMeetingGuard\]/);
});
