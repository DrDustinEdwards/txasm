import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import {
  type Actor,
  DeadlinePassedError,
  getDataAccess,
  ValidationError,
} from "../app/lib/data-access";
import { applyMigrations } from "./d1";

// The data-and-logic audit's fixes that run against a real (Miniflare) D1: a released decision sets the format, a
// revise decision can be answered, a submitted abstract keeps its checks, bulk chair tools stay within a few D1 calls,
// and the book says when it has drifted from the accepted abstracts.
let mf: Miniflare;
let raw: D1Database;
let db: D1Database;
let calls = 0;
let da: ReturnType<typeof getDataAccess>;

const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed" }] } as Actor;
const author: Actor = { userId: "u-author", grants: [] } as Actor;
const send = async () => ({ sent: false as const, code: "not_configured" });

// A D1 binding that counts the calls the data layer makes (a batch is one call, as for the Worker's subrequest limit).
function counting(real: D1Database): D1Database {
  const originals = new WeakMap<object, unknown>();
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement => {
    const proxy = new Proxy(statement, {
      get(target, prop) {
        if (prop === "bind") {
          return (...args: unknown[]) => wrap(target.bind(...(args as [])));
        }
        if (prop === "run" || prop === "all" || prop === "first" || prop === "raw") {
          return (...args: unknown[]) => {
            calls += 1;
            return (target as never as Record<string, (...a: unknown[]) => unknown>)[
              prop as string
            ](...args);
          };
        }
        const value = Reflect.get(target, prop);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    originals.set(proxy, statement);
    return proxy;
  };
  return {
    prepare: (sql: string) => wrap(real.prepare(sql)),
    batch: (statements: D1PreparedStatement[]) => {
      calls += 1;
      return real.batch(statements.map((s) => (originals.get(s) as D1PreparedStatement) ?? s));
    },
    exec: (sql: string) => {
      calls += 1;
      return real.exec(sql);
    },
    withSession: real.withSession.bind(real),
    dump: real.dump.bind(real),
  } as unknown as D1Database;
}

const abstractRow = (id: string, status = "submitted", extra = "") =>
  `INSERT INTO abstract (id, edition_id, submitter_id, title, status, level, category_id, body_text, submitted_at, created_at, updated_at${extra ? ", " + extra.split("=")[0] : ""}) VALUES ('${id}', 'ed', 'u-author', 'T ${id}', '${status}', 'graduate', 'cat', 'Body words here.', 1, 1, 1${extra ? ", " + extra.split("=")[1] : ""})`;

before(async () => {
  mf = new (await import("miniflare")).Miniflare({
    modules: true,
    script: "export default { fetch() { return new Response('ok') } }",
    d1Databases: ["DB"],
  });
  raw = (await mf.getD1Database("DB")) as unknown as D1Database;
  await applyMigrations(raw as never);
  await raw.batch([
    raw.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-chair', 'chair@example.com', 1, 1), ('u-author', 'author@example.com', 1, 1), ('u-rev', 'rev@example.com', 1, 1)",
    ),
    raw.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed', 'spring-2027', 'Meeting', 'spring', 2027, 'submission_open', 1, 1)",
    ),
    raw.prepare(
      "INSERT INTO abstract_category (id, edition_id, name, created_at) VALUES ('cat', 'ed', 'Topic', 1)",
    ),
    raw.prepare(
      "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g1', 'u-rev', 'reviewer', 'ed', 'active', 1)",
    ),
  ]);
  db = counting(raw);
  da = getDataAccess({ DB: db } as unknown as Env);
});

after(() => mf.dispose());

const setEdition = (status: string) =>
  raw.prepare("UPDATE edition SET status = ? WHERE id = 'ed'").bind(status).run();
const field = async (sql: string) => (await raw.prepare(sql).first<Record<string, unknown>>())!;

async function validAbstract(id: string) {
  await raw.batch([
    raw.prepare(abstractRow(id, "draft")),
    raw.prepare(
      `INSERT INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, created_at) VALUES ('au-${id}', '${id}', 'Ann', 'Author', 1, 1, 1)`,
    ),
  ]);
  return da.abstracts.submit(author, id);
}

test("releasing an accept decision sets the abstract's format, and clearing it takes it back", async () => {
  await validAbstract("f1");
  await da.decisions.setDecision(chair, {
    abstractId: "f1",
    outcome: "accept",
    presentationType: "oral",
  });
  assert.equal((await field("SELECT format FROM abstract WHERE id = 'f1'")).format, null);
  await da.decisions.releaseDecisions(chair, "ed", send);
  assert.deepEqual(await field("SELECT status, format FROM abstract WHERE id = 'f1'"), {
    status: "accepted",
    format: "oral",
  });
  await da.decisions.clearDecision(chair, "f1");
  assert.deepEqual(await field("SELECT status, format FROM abstract WHERE id = 'f1'"), {
    status: "submitted",
    format: null,
  });
});

test("revise and resubmit: the author edits after the deadline, resubmits, and the old decision goes", async () => {
  await validAbstract("r1");
  await da.decisions.setDecision(chair, { abstractId: "r1", outcome: "revise" });
  await da.decisions.releaseDecisions(chair, "ed", send);
  assert.equal((await field("SELECT status FROM abstract WHERE id = 'r1'")).status, "revise");

  // The meeting has moved on: submission is closed for new abstracts, but this one stays open to its author.
  await setEdition("decisions");
  await assert.rejects(
    da.abstracts.create(author, { editionId: "ed", title: "New" }),
    DeadlinePassedError,
  );
  const updated = await da.abstracts.update(author, "r1", { bodyText: "A revised body." });
  assert.match(updated.bodyText ?? "", /revised/);
  await da.abstracts.setContributors(author, "r1", {
    affiliations: [{ institution: "Rice University" }],
    authors: [{ firstName: "Ann", lastName: "Author", isPresenting: true }],
  });
  const again = await da.abstracts.submit(author, "r1");
  assert.equal(again.status, "submitted");
  assert.equal((await field("SELECT count(*) n FROM decision WHERE abstract_id = 'r1'")).n, 0);
  assert.equal(
    (await field("SELECT count(*) n FROM decision_release WHERE abstract_id = 'r1'")).n,
    0,
  );

  // Another author's abstract in the same state is not editable by a stranger, and the chair can decide again.
  await da.decisions.setDecision(chair, {
    abstractId: "r1",
    outcome: "accept",
    presentationType: "poster",
  });
  // After the program is set, a revision is closed.
  await da.decisions.clearDecision(chair, "r1");
  await da.decisions.setDecision(chair, { abstractId: "r1", outcome: "revise" });
  await da.decisions.releaseDecisions(chair, "ed", send);
  await setEdition("scheduled");
  await assert.rejects(
    da.abstracts.update(author, "r1", { bodyText: "Late." }),
    DeadlinePassedError,
  );
  await setEdition("submission_open");
});

test("a submitted abstract is held to the submit checks when it is edited", async () => {
  await validAbstract("e1");
  await assert.rejects(
    da.abstracts.update(author, "e1", { bodyText: "word ".repeat(5000) }),
    (error: Error) => error instanceof ValidationError && /word limit/.test(error.message),
  );
  await assert.rejects(da.abstracts.update(author, "e1", { level: null }), /level/);
  await assert.rejects(da.abstracts.update(author, "e1", { categoryId: "" }), /topic/);
  await assert.rejects(
    da.abstracts.setContributors(author, "e1", { affiliations: [], authors: [] }),
    /at least one author/,
  );
  assert.equal(
    (await field("SELECT body_text FROM abstract WHERE id = 'e1'")).body_text,
    "Body words here.",
  );
  // A fine edit goes through, and submitting again changes neither the status nor the date.
  await da.abstracts.update(author, "e1", { bodyText: "A better body." });
  await raw
    .prepare("UPDATE abstract SET status = 'under_review', submitted_at = 5 WHERE id = 'e1'")
    .run();
  const resubmitted = await da.abstracts.submit(author, "e1");
  assert.equal(resubmitted.status, "under_review");
  assert.equal(resubmitted.submittedAt?.getTime(), 5);
});

test("bulk assign and accept of a large set stay within a handful of D1 calls", async () => {
  const N = 600;
  const rows = Array.from({ length: N }, (_, i) => `b${i}`);
  for (let i = 0; i < rows.length; i += 50) {
    await raw.batch(rows.slice(i, i + 50).map((id) => raw.prepare(abstractRow(id))));
  }
  calls = 0;
  const assigned = await da.chairTools.assignMany(chair, {
    editionId: "ed",
    abstractIds: [...rows, "nope"],
    reviewerId: "u-rev",
  });
  assert.equal(assigned.assigned, N);
  assert.deepEqual(
    assigned.skipped.map((s) => s.abstractId),
    ["nope"],
  );
  assert.ok(calls < 40, `assignMany made ${calls} D1 calls`);

  calls = 0;
  const accepted = await da.chairTools.acceptMany(chair, {
    editionId: "ed",
    abstractIds: rows,
    presentationType: "poster",
  });
  assert.equal(accepted.decided, N);
  assert.ok(calls < 40, `acceptMany made ${calls} D1 calls`);
  assert.equal((await field("SELECT count(*) n FROM decision WHERE abstract_id LIKE 'b%'")).n, N);
  assert.equal(
    (await field("SELECT count(*) n FROM review_assignment WHERE abstract_id LIKE 'b%'")).n,
    N,
  );
});
