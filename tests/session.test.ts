import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { Miniflare } from "miniflare";
import { applyMigrations } from "./d1";

// getSessionUser against real Better Auth and real D1. A signed-in GET once read as signed out on every page:
// given the request, Better Auth answers with a Response unless the call says asResponse: false, and a Response
// has no user. site-runtime sessionLookup always says it.
//
// auth.server.ts reads env from cloudflare:workers, which Node cannot load, so the test serves that module itself.
const workerEnv: Record<string, unknown> = {};
(globalThis as { __txasmTestEnv?: unknown }).__txasmTestEnv = workerEnv;
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "cloudflare:workers"
      ? { url: "txasm-test:cloudflare-workers", shortCircuit: true }
      : next(specifier, context),
  load: (url, context, next) =>
    url === "txasm-test:cloudflare-workers"
      ? {
          format: "module",
          source:
            "export const env = globalThis.__txasmTestEnv; export const waitUntil = (promise) => promise;",
          shortCircuit: true,
        }
      : next(url, context),
});

let mf: Miniflare;
let cookie: string;
let databaseDown = false;
let getSessionUser: typeof import("../app/lib/auth.server").getSessionUser;

before(async () => {
  mf = new Miniflare({
    modules: true,
    script: "export default { fetch() { return new Response('ok') } }",
    d1Databases: ["DB"],
  });
  const db = await mf.getD1Database("DB");
  await applyMigrations(db);
  Object.assign(workerEnv, {
    // The sign-in setup keeps the database it was built with, so an outage is switched on in that same object.
    DB: new Proxy(db, {
      get: (target, key) => {
        if (databaseDown && (key === "prepare" || key === "batch")) {
          return () => {
            throw new Error("D1_ERROR: the database is down");
          };
        }
        const value = Reflect.get(target, key) as unknown;
        return typeof value === "function" ? value.bind(target) : value;
      },
    }),
    BETTER_AUTH_URL: "https://example.com",
    BETTER_AUTH_SECRET: "test-secret-for-the-session-read-0123456789",
  });
  const auth = await import("../app/lib/auth.server");
  getSessionUser = auth.getSessionUser;

  // A signed-in reader: their user and session rows, and the signed cookie a sign-in would have set.
  const ctx = await (await auth.getAuth(workerEnv as unknown as Env)).$context;
  const user = await ctx.internalAdapter.createUser(
    {
      email: "reader@example.com",
      name: "Sample Reader",
      emailVerified: true,
    },
    { method: "magic-link" },
  );
  const session = await ctx.internalAdapter.createSession(user.id);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(ctx.secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = btoa(
    String.fromCharCode(
      ...new Uint8Array(
        await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(session.token)),
      ),
    ),
  );
  cookie = `${ctx.authCookies.sessionToken.name}=${encodeURIComponent(`${session.token}.${signature}`)}`;
});

after(async () => {
  await mf?.dispose();
});

test("a signed-in GET finds the reader", async () => {
  const page = new Request("https://example.com/account", { headers: { cookie } });
  assert.equal((await getSessionUser(page))?.email, "reader@example.com");
});

// A cookie that names no session is a signed-out reader, not a fault.
test("a cookie that names no session reads as signed out", async () => {
  const name = cookie.split("=")[0];
  const page = new Request("https://example.com/account", {
    headers: { cookie: `${name}=not-a-session.bm90LWEtc2lnbmF0dXJl` },
  });
  assert.equal(await getSessionUser(page), null);
});

// An outage is not a sign-out: when the session cannot be read the fault is thrown, so the reader sees the error page
// and the outage is reported, and is not sent to the sign-in page as if signed out.
test("a fault reading the session is thrown, not read as signed out", async () => {
  databaseDown = true;
  try {
    const page = new Request("https://example.com/account", { headers: { cookie } });
    await assert.rejects(getSessionUser(page), /database is down/);
  } finally {
    databaseDown = false;
  }
  const page = new Request("https://example.com/account", { headers: { cookie } });
  assert.equal((await getSessionUser(page))?.email, "reader@example.com");
});

// A sign-in setup that failed to build (its first database read at a cold start) is built again on the next call,
// not kept as a failure for the life of the isolate.
test("a failed build of the sign-in setup is not kept", async () => {
  const { getAuth } = await import("../app/lib/auth.server");
  // A second env object is a second setup (the cache is per env); it shares the switchable database.
  const flaky = { ...workerEnv } as unknown as Env;
  databaseDown = true;
  await assert.rejects(getAuth(flaky), /database is down/);
  databaseDown = false;
  assert.ok((await getAuth(flaky)).api, "the next call builds the setup again");
});

// Workers refuses a promise handed from one request to another when the first request ends before it settles ("This
// promise was created by a request that has since ended"). So a build in flight is never shared: each caller that
// finds no finished setup builds its own, and only a finished one is kept.
test("a sign-in setup still being built is not handed to another caller", async () => {
  const { getAuth } = await import("../app/lib/auth.server");
  const fresh = { ...workerEnv } as unknown as Env;
  const first = getAuth(fresh);
  const second = getAuth(fresh);
  assert.notStrictEqual(
    first,
    second,
    "the second caller does not wait on the first caller's build",
  );
  const [one, two] = await Promise.all([first, second]);
  assert.ok(one.api && two.api);
  assert.strictEqual(await getAuth(fresh), await getAuth(fresh), "a finished setup is kept");
});
