import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EDITION,
  asRouteContext,
  db,
  request,
  setUpRouteHarness,
  workerEnv,
} from "./route-harness";

// How many trips to D1 each admin page makes, and how many of them it waits on one after another. Every trip crosses
// from the Worker to the database, so a page that asks once per person or per registration slows down as the data
// grows (the People page took 17 seconds that way, 12-11). Each page is loaded twice, with more people, registrations,
// abstracts and list lines the second time: the trips must not grow, and the waits in a row must stay within the page's
// budget. Lower a budget when a page gets faster; raising one needs a reason in the commit.
setUpRouteHarness();

// Round trips to D1: each statement run on its own, and each batch, is one.
let trips = 0;
// Every trip is held to answer with the others of its wave, as if each took the same time. A wave takes every trip
// that starts before all of its trips have answered (work between reads, such as checking a session's signature, is
// far shorter than a trip), and its trips answer together, so a read that needs another's answer starts the next
// wave. The waves are then the trips a page waits on one after another, the same on a fast or a slow machine:
// counting whichever trips happened to be running let a sibling that answered early turn a dependent read into a new
// wave, on CI only.
let waveCount = 0;
let open: Array<Promise<unknown>> | null = null;
let held: Promise<void> = Promise.resolve();
const waves = () => waveCount;
function resetWaves() {
  waveCount = 0;
}
async function trip<T>(run: () => Promise<T>): Promise<T> {
  trips++;
  if (!open) {
    waveCount++;
    const wave: Array<Promise<unknown>> = [];
    open = wave;
    held = (async () => {
      // Wait until every trip of the wave has answered, counting the ones that joined while it waited.
      for (let seen = -1; seen !== wave.length;) {
        seen = wave.length;
        await Promise.allSettled(wave);
        await new Promise((done) => setImmediate(done));
      }
      open = null;
    })();
  }
  const result = run();
  open.push(result);
  await held;
  return result;
}
const RUNS = new Set(["all", "raw", "run", "first"]);
function counted<T extends object>(statement: T): T {
  return new Proxy(statement, {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver);
      if (typeof value !== "function") return value;
      if (key === "bind") return (...args: unknown[]) => counted(value.apply(target, args));
      if (RUNS.has(String(key)))
        return (...args: unknown[]) => trip(() => value.apply(target, args));
      return value.bind(target);
    },
  });
}
function countingDb<T extends object>(inner: T): T {
  return new Proxy(inner, {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver);
      if (typeof value !== "function") return value;
      if (key === "prepare") return (sql: string) => counted(value.call(target, sql));
      if (key === "batch" || key === "exec")
        return (...args: unknown[]) => trip(() => value.apply(target, args));
      return value.bind(target);
    },
  });
}

const PAGES: { path: string; file: string; params?: Record<string, string>; budget: number }[] = [
  { path: "/admin", file: "admin", budget: 3 },
  { path: "/admin/people", file: "admin.people", budget: 3 },
  { path: "/admin/people/review", file: "admin.people.review", budget: 4 },
  { path: "/admin/people/schools", file: "admin.people.schools", budget: 2 },
  { path: "/admin/members", file: "admin.members", budget: 2 },
  { path: "/admin/officers", file: "admin.officers", budget: 3 },
  { path: "/admin/awards", file: "admin.awards", budget: 2 },
  { path: "/admin/documents", file: "admin.documents", budget: 2 },
  { path: "/admin/messages", file: "admin.messages", budget: 3 },
  { path: "/admin/mail", file: "admin.mail", budget: 3 },
  { path: "/admin/trail", file: "admin.trail", budget: 2 },
  { path: "/admin/settings", file: "admin.settings", budget: 2 },
  { path: "/admin/features", file: "admin.features", budget: 2 },
  { path: "/admin/guides", file: "admin.guides", budget: 2 },
  {
    path: `/admin/editions/${EDITION}`,
    file: "admin.editions.$editionId",
    params: { editionId: EDITION },
    budget: 5,
  },
  {
    path: `/admin/editions/${EDITION}/planning`,
    file: "admin.editions.$editionId.planning",
    params: { editionId: EDITION },
    budget: 3,
  },
  {
    path: `/admin/editions/${EDITION}/planning/budget`,
    file: "admin.editions.$editionId.planning.budget",
    params: { editionId: EDITION },
    budget: 4,
  },
  {
    path: `/admin/editions/${EDITION}/planning/venue`,
    file: "admin.editions.$editionId.planning.venue",
    params: { editionId: EDITION },
    budget: 4,
  },
  {
    path: `/admin/editions/${EDITION}/registrations`,
    file: "admin.editions.$editionId.registrations",
    params: { editionId: EDITION },
    budget: 4,
  },
  {
    path: `/admin/editions/${EDITION}/payments`,
    file: "admin.editions.$editionId.payments",
    params: { editionId: EDITION },
    budget: 3,
  },
  {
    path: `/admin/editions/${EDITION}/review`,
    file: "admin.editions.$editionId.review",
    params: { editionId: EDITION },
    budget: 3,
  },
  {
    path: `/admin/editions/${EDITION}/decisions`,
    file: "admin.editions.$editionId.decisions",
    params: { editionId: EDITION },
    budget: 4,
  },
  {
    path: `/admin/editions/${EDITION}/presenters`,
    file: "admin.editions.$editionId.presenters",
    params: { editionId: EDITION },
    budget: 5,
  },
  {
    path: `/admin/editions/${EDITION}/people`,
    file: "admin.editions.$editionId.people",
    params: { editionId: EDITION },
    budget: 4,
  },
  {
    path: `/admin/editions/${EDITION}/program`,
    file: "admin.editions.$editionId.program",
    params: { editionId: EDITION },
    budget: 5,
  },
  {
    path: `/admin/editions/${EDITION}/judging`,
    file: "admin.editions.$editionId.judging",
    params: { editionId: EDITION },
    budget: 5,
  },
  {
    path: `/admin/editions/${EDITION}/check-in`,
    file: "admin.editions.$editionId.check-in",
    params: { editionId: EDITION },
    budget: 3,
  },
  {
    path: `/admin/editions/${EDITION}/certificates`,
    file: "admin.editions.$editionId.certificates",
    params: { editionId: EDITION },
    budget: 5,
  },
  {
    path: `/admin/editions/${EDITION}/badges`,
    file: "admin.editions.$editionId.badges",
    params: { editionId: EDITION },
    budget: 3,
  },
];

async function measure() {
  const out: Record<string, { trips: number; waves: number } | string> = {};
  for (const page of PAGES) {
    const { loader } = await import(`../app/routes/${page.file}.tsx`);
    trips = 0;
    resetWaves();
    try {
      await loader({
        request: request(page.path, "admin"),
        params: page.params ?? {},
        context: asRouteContext(),
      } as never);
      out[page.path] = { trips, waves: waves() };
    } catch (error) {
      out[page.path] =
        `threw ${error instanceof Response ? error.status : String(error).slice(0, 80)}`;
    }
  }
  return out;
}

async function seed(n: number, tag: string) {
  const { getDataAccess } = await import("../app/lib/data-access");
  const da = getDataAccess(workerEnv as unknown as Env);
  const fee = (await db
    .prepare("SELECT id FROM registration_category WHERE edition_id = ?")
    .bind(EDITION)
    .first<{ id: string }>())!;
  for (let i = 0; i < n; i++) {
    const id = `${tag}-u${i}`;
    await db
      .prepare("INSERT INTO user (id, email, name, created_at, updated_at) VALUES (?, ?, ?, 1, 1)")
      .bind(id, `${id}@example.com`, id)
      .run();
    await da.registrations.register({ userId: id, grants: [] } as never, EDITION, {
      categoryId: fee.id,
      firstName: `Wren${i}`,
      lastName: `Tallis${tag}`,
      email: `${id}@example.com`,
      institution: `School ${i}`,
      photoOk: true,
    });
    await db
      .prepare(
        "INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'accepted', 1, 1)",
      )
      .bind(`${id}-a`, EDITION, id, `Study ${i}`)
      .run();
    await db
      .prepare(
        "INSERT INTO person (id, display_name, given_name, family_name, institution, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 1)",
      )
      .bind(`${id}-p`, `Ash${i} Morrow${tag}`, `Ash${i}`, `Morrow${tag}`, `School ${i}`)
      .run();
    await db
      .prepare(
        "INSERT INTO person_name (id, person_id, name, normalized, created_at) VALUES (?, ?, ?, ?, 1)",
      )
      .bind(`${id}-pn`, `${id}-p`, `Ash${i} Morrow${tag}`, `ash${i} morrow${tag}`.toLowerCase())
      .run();
    await db
      .prepare("INSERT INTO person_email (id, person_id, email, created_at) VALUES (?, ?, ?, 1)")
      .bind(`${id}-pe`, `${id}-p`, `${id}-p@example.com`)
      .run();
    await db
      .prepare(
        "INSERT INTO contact_import (batch, event_label, edition_id, role, given_name, family_name, email, abstract_title) VALUES ('b1', 'CSV meeting', ?, 'submitter', ?, ?, ?, ?)",
      )
      .bind(EDITION, `Ash${i}`, `Morrow${tag}`, `${id}-p@example.com`, `Study ${i}`)
      .run();
    await db
      .prepare(
        "INSERT INTO membership (kind, batch, given_name, family_name, email, starts_at, ends_at) VALUES ('list', '2026-12-10', ?, ?, ?, 1, 4102444800000)",
      )
      .bind(`Rue${i}`, `Kestrel${tag}`, `${id}-m@example.com`)
      .run();
  }
  await db.prepare("UPDATE registration SET payment_status = 'paid'").run();
  await da.memberships.rebuild({
    userId: "admin",
    grants: [{ role: "admin", editionId: null }],
  } as never);
}

test("no admin page asks the database once per row, and each stays within its waits in a row", async () => {
  workerEnv.DB = countingDb(db);
  await seed(15, "x");
  const before = await measure();
  await seed(15, "y");
  const after = await measure();
  for (const page of PAGES) {
    const a = before[page.path];
    const b = after[page.path];
    assert.ok(
      typeof a === "object" && typeof b === "object",
      `${page.path} did not load: ${String(a)}`,
    );
    assert.equal(b.trips, a.trips, `${page.path} makes more database trips as the data grows`);
    assert.ok(
      b.waves <= page.budget,
      `${page.path} waits on ${b.waves} database trips in a row, over its budget of ${page.budget}`,
    );
  }
});

// The public pages a visitor or a crawler opens most, on a meeting that is over: a cache miss renders each of them.
test("the public meeting pages stay within their waits in a row", async () => {
  workerEnv.DB = countingDb(db);
  await db.prepare("UPDATE edition SET status = 'archived' WHERE id = ?").bind(EDITION).run();
  const ref = (await db
    .prepare("SELECT id FROM abstract WHERE edition_id = ? AND status = 'accepted' LIMIT 1")
    .bind(EDITION)
    .first<{ id: string }>())!.id;
  const slug = "csv-2027";
  // The home route writes JSX outside a component, which this runner compiles to React.createElement.
  Object.assign(globalThis, { React: await import("react") });
  const pages: { file: string; path: string; params: Record<string, string>; budget: number }[] = [
    { file: "home", path: "/", params: {}, budget: 4 },
    { file: "meetings", path: "/meetings", params: {}, budget: 1 },
    { file: "abstracts", path: "/abstracts", params: {}, budget: 1 },
    { file: "meetings.$slug", path: `/meetings/${slug}`, params: { slug }, budget: 4 },
    {
      file: "meetings.$slug.abstracts",
      path: `/meetings/${slug}/abstracts`,
      params: { slug },
      budget: 3,
    },
    {
      file: "meetings.$slug.program",
      path: `/meetings/${slug}/program`,
      params: { slug },
      budget: 3,
    },
    {
      file: "meetings.$slug.abstracts.$ref",
      path: `/meetings/${slug}/abstracts/${ref}`,
      params: { slug, ref },
      budget: 3,
    },
    { file: "trail", path: "/trail", params: {}, budget: 1 },
  ];
  for (const page of pages) {
    const { loader } = await import(`../app/routes/${page.file}.tsx`);
    trips = 0;
    resetWaves();
    // A page with nothing to show answers with a redirect; its reads still count.
    await Promise.resolve(
      loader({
        request: request(page.path),
        params: page.params,
        context: asRouteContext(),
      } as never),
    ).catch((thrown: unknown) => {
      if (!(thrown instanceof Response)) throw thrown;
    });
    assert.ok(trips > 0, `${page.path} read nothing, so its budget measured no work`);
    assert.ok(
      waves() <= page.budget,
      `${page.path} waits on ${waves()} database trips in a row, over its budget of ${page.budget}`,
    );
  }
});
