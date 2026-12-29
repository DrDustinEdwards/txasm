import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor, ForbiddenError, NotFoundError } from "../app/lib/data-access";
import { submitContactForm } from "../app/lib/contact-form.server";
import { HONEYPOT } from "../app/lib/contact-limits";
import { openTestData } from "./d1";

// The contact form: the three bot layers, what is stored, who may read it, and that no log line holds the message.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let db: D1Database;
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const visitor: Actor = { userId: "u-visitor", grants: [] } as Actor;
const SECRET_WORDS = "zebra-quartz-private-words";

const count = async () =>
  (await db.prepare("SELECT count(*) AS n FROM contact_message").first<{ n: number }>())?.n;

// A counter that allows `max` hits per key, standing in for the RateLimiter Durable Object.
function limiter(max: number, globalMax = Infinity) {
  const used = new Map<string, number>();
  return {
    used,
    idFromName: (name: string) => name,
    get: (id: string) => ({
      hit: async () => {
        used.set(id, (used.get(id) ?? 0) + 1);
        return {
          ok: (used.get(id) ?? 0) <= (id.startsWith("contact-day") ? globalMax : max),
          used: 0,
          limit: max,
          retryAfterSeconds: 60,
          window: 3600,
        };
      },
    }),
  };
}

const makeEnv = (extra: Record<string, unknown> = {}) =>
  ({
    DB: db,
    BETTER_AUTH_URL: "https://txasm.test",
    RATE_LIMITER: limiter(5),
    ...extra,
  }) as unknown as Env;

const post = (fields: Record<string, string>, ip = "198.51.100.1") => {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  const request = new Request("https://txasm.test/contact", {
    method: "POST",
    headers: { "CF-Connecting-IP": ip },
  });
  return { request, form };
};
const good = { name: "Zed Quill", email: "zed@example.com", message: SECRET_WORDS };

before(async () => {
  ({ mf, da } = await openTestData());
  db = (await mf.getD1Database("DB")) as unknown as D1Database;
  await db
    .prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-admin', 'admin@example.com', 1, 1)",
    )
    .run();
});

after(() => mf.dispose());

test("a filled honeypot is thanked and stores nothing", async () => {
  const { request, form } = post({ ...good, [HONEYPOT]: "http://spam.example" });
  const result = await submitContactForm(makeEnv(), request, form);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { sent: true });
  assert.equal(await count(), 0);
});

test("a message is checked before anything is stored", async () => {
  const env = makeEnv();
  for (const bad of [
    { ...good, name: "  " },
    { ...good, email: "not-an-email" },
    { ...good, message: "" },
    { ...good, message: "x".repeat(4001) },
  ]) {
    const { request, form } = post(bad);
    const result = await submitContactForm(env, request, form);
    assert.equal(result.status, 400);
  }
  assert.equal(await count(), 0);
  const edge = post({ ...good, message: "x".repeat(4000) });
  assert.equal((await submitContactForm(env, edge.request, edge.form)).status, 200);
  assert.equal(await count(), 1);
  await db.prepare("DELETE FROM contact_message").run();
});

test("a refused message names every field in error at once", async () => {
  const { request, form } = post({ name: "", email: "nope", message: "" });
  const result = await submitContactForm(makeEnv(), request, form);
  assert.equal(result.status, 400);
  assert.deepEqual("fieldErrors" in result.body && result.body.fieldErrors.map((f) => f.id), [
    "contact-name",
    "contact-email",
    "contact-message",
  ]);
});

test("a stored message never appears in a log line", async () => {
  const lines: string[] = [];
  const originals = {
    log: console.log,
    warn: console.warn,
    error: console.error,
    info: console.info,
  };
  for (const key of Object.keys(originals) as (keyof typeof originals)[]) {
    console[key] = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
  }
  try {
    await da.settings.update(admin, { contactEmail: "branch@example.com" });
    const { request, form } = post(good, "198.51.100.2");
    assert.equal((await submitContactForm(makeEnv(), request, form)).status, 200);
  } finally {
    Object.assign(console, originals);
  }
  assert.ok(lines.some((line) => line.includes("contact_message_stored")));
  for (const line of lines) {
    assert.ok(!line.includes(SECRET_WORDS), line);
    assert.ok(!line.includes("zed@example.com"), line);
  }
  assert.equal(await count(), 1);
  await db.prepare("DELETE FROM contact_message").run();
});

test("a visitor is limited to five messages an hour", async () => {
  const env = makeEnv();
  const results = [];
  for (let i = 0; i < 6; i++) {
    const { request, form } = post(good, "198.51.100.3");
    results.push((await submitContactForm(env, request, form)).status);
  }
  assert.deepEqual(results, [200, 200, 200, 200, 200, 429]);
  const other = post({ ...good, email: "other@example.com" }, "198.51.100.4");
  assert.equal((await submitContactForm(env, other.request, other.form)).status, 200);
  await db.prepare("DELETE FROM contact_message").run();
});

test("one sender cannot use up the cap everyone shares: their own limits come first and count toward it only when they pass", async () => {
  const counter = limiter(5);
  const env = makeEnv({ RATE_LIMITER: counter });
  const shared = () => counter.used.get("contact-day:all") ?? 0;
  // One address from one network: five get in, the rest stop at the network's limit and never reach the shared counter.
  const sameNetwork = [];
  for (let i = 0; i < 8; i++) {
    const { request, form } = post({ ...good, email: "bot@example.com" }, "203.0.113.50");
    sameNetwork.push((await submitContactForm(env, request, form)).status);
  }
  assert.deepEqual(sameNetwork, [200, 200, 200, 200, 200, 429, 429, 429]);
  assert.equal(shared(), 5);
  // The same address from many networks: stopped by the address limit, again before the shared counter.
  const sameAddress = [];
  for (let i = 0; i < 3; i++) {
    const { request, form } = post({ ...good, email: "bot@example.com" }, `203.0.113.${60 + i}`);
    sameAddress.push((await submitContactForm(env, request, form)).status);
  }
  assert.deepEqual(sameAddress, [429, 429, 429]);
  assert.equal(shared(), 5);
  // Everyone else still gets through, and the key holds a digest, never the address.
  const { request, form } = post({ ...good, email: "real@example.com" }, "203.0.113.70");
  assert.equal((await submitContactForm(env, request, form)).status, 200);
  assert.equal(shared(), 6);
  assert.equal(
    [...counter.used.keys()].some((key) => key.includes("example.com")),
    false,
  );
  await db.prepare("DELETE FROM contact_message").run();
});

test("Turnstile is required when its keys are set", async () => {
  const env = makeEnv({ TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET_KEY: "secret" });
  const siteverify = (success: boolean) =>
    (async () => Response.json({ success, hostname: "txasm.test" })) as typeof fetch;

  const refused = post({ ...good, "cf-turnstile-response": "bad" }, "198.51.100.5");
  const no = await submitContactForm(env, refused.request, refused.form, {
    fetch: siteverify(false),
  });
  assert.equal(no.status, 400);
  const missing = post(good, "198.51.100.5");
  assert.equal(
    (await submitContactForm(env, missing.request, missing.form, { fetch: siteverify(false) }))
      .status,
    400,
  );
  assert.equal(await count(), 0);

  const passed = post({ ...good, "cf-turnstile-response": "ok" }, "198.51.100.5");
  const yes = await submitContactForm(env, passed.request, passed.form, {
    fetch: siteverify(true),
  });
  assert.equal(yes.status, 200);
  assert.equal(await count(), 1);
});

test("a post that fails Turnstile uses up nothing of its network's or address's allowance", async () => {
  const counter = limiter(5);
  const env = makeEnv({
    RATE_LIMITER: counter,
    TURNSTILE_SITE_KEY: "site",
    TURNSTILE_SECRET_KEY: "secret",
  });
  const siteverify = (success: boolean) =>
    (async () => Response.json({ success, hostname: "txasm.test" })) as typeof fetch;
  const before = await count();
  // A bot behind the same network address as a real sender fails the check many times over.
  for (let i = 0; i < 8; i += 1) {
    const bot = post({ ...good, "cf-turnstile-response": "bad" }, "198.51.100.77");
    const refused = await submitContactForm(env, bot.request, bot.form, {
      fetch: siteverify(false),
    });
    assert.equal(refused.status, 400);
  }
  assert.equal(counter.used.size, 0);
  const real = post({ ...good, "cf-turnstile-response": "ok" }, "198.51.100.77");
  const sent = await submitContactForm(env, real.request, real.form, { fetch: siteverify(true) });
  assert.equal(sent.status, 200);
  assert.equal(await count(), (before ?? 0) + 1);
});

test("only an admin lists messages or marks one handled", async () => {
  await assert.rejects(da.contactMessages.list(visitor), ForbiddenError);
  const [row] = (await da.contactMessages.list(admin)).rows;
  assert.equal(row.handledAt, null);
  await assert.rejects(da.contactMessages.markHandled(visitor, row.id), ForbiddenError);
  await da.contactMessages.markHandled(admin, row.id);
  const [after] = (await da.contactMessages.list(admin)).rows;
  assert.ok(after.handledAt);
  assert.equal(after.handledById, "u-admin");
  // A second admin pressing it later does not take the first one's place.
  await da.contactMessages.markHandled({ ...admin, userId: "u-visitor" }, row.id);
  const [still] = (await da.contactMessages.list(admin)).rows;
  assert.deepEqual([still.handledById, still.handledAt], [after.handledById, after.handledAt]);
  await assert.rejects(da.contactMessages.markHandled(admin, "missing"), NotFoundError);
});

test("messages are listed newest first", async () => {
  await db
    .prepare(
      "INSERT INTO contact_message (id, name, email, message, created_at) VALUES ('old', 'A', 'a@example.com', 'm', 1), ('new', 'B', 'b@example.com', 'm', 9999999999999)",
    )
    .run();
  const { rows } = await da.contactMessages.list(admin);
  assert.equal(rows[0].id, "new");
});

test("the admin list comes a page at a time, and a daily cap stops a flood", async () => {
  await db.prepare("DELETE FROM contact_message").run();
  await db.batch(
    Array.from({ length: 5 }, (_, i) =>
      db
        .prepare(
          "INSERT INTO contact_message (id, name, email, message, created_at) VALUES (?, 'N', 'n@example.com', 'm', ?)",
        )
        .bind(`m${i}`, 1000 + i),
    ),
  );
  const first = await da.contactMessages.list(admin, { limit: 2 });
  assert.deepEqual(
    first.rows.map((r) => r.id),
    ["m4", "m3"],
  );
  assert.equal(first.more, true);
  const last = await da.contactMessages.list(admin, { limit: 2, offset: 4 });
  assert.deepEqual(
    last.rows.map((r) => r.id),
    ["m0"],
  );
  assert.equal(last.more, false);

  // 300 a day for everyone together, whatever the address.
  await db.prepare("DELETE FROM contact_message").run();
  const env = makeEnv({ RATE_LIMITER: limiter(1000, 2) });
  const statuses = [];
  for (let i = 0; i < 3; i++) {
    const { request, form } = post(good, `203.0.113.${i + 1}`);
    statuses.push((await submitContactForm(env, request, form)).status);
  }
  assert.deepEqual(statuses, [200, 200, 429]);
  await db.prepare("DELETE FROM contact_message").run();
});

test("a settings read that fails after the message is stored does not turn it into an error", async () => {
  const before = (await count()) ?? 0;
  const failing = new Proxy(db, {
    get(target, prop) {
      if (prop === "prepare") {
        return (sql: string) => {
          if (/platform_settings/.test(sql)) throw new Error("D1 is unavailable");
          return target.prepare(sql);
        };
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const { request, form } = post(
    { ...good, message: "kept although settings failed" },
    "198.51.100.77",
  );
  const result = await submitContactForm(makeEnv({ DB: failing }), request, form);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { sent: true });
  assert.equal(await count(), before + 1);
});
