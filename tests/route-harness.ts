import { after, before } from "node:test";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { Miniflare } from "miniflare";
import { RouterContextProvider } from "react-router";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { applyMigrations } from "./d1";
import { workerdBucket } from "./r2";

// What the route tests share: route handlers called with a Request as the Worker would. Signed-in requests carry a
// real Better Auth session cookie over a real D1 (as session.test.ts does), and the admin ones come from localhost,
// where ACCESS_DEV_BYPASS stands in for Cloudflare Access. Each test file that imports this gets its own D1 and
// buckets, set up by setUpRouteHarness.
//
// auth.server.ts reads env from cloudflare:workers, which Node cannot load, so the test serves that module itself.
export const workerEnv: Record<string, unknown> = {};
(globalThis as { __txasmTestEnv?: unknown }).__txasmTestEnv = workerEnv;
// The routes import app files as ~/lib/..., an alias Vite resolves and Node does not, so the test resolves it too.
const fromApp = (specifier: string) => {
  const base = new URL(`../app/${specifier.slice(2)}`, import.meta.url);
  const found = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]
    .map((ending) => new URL(`${base.href}${ending}`))
    .find((url) => existsSync(url) && !url.pathname.endsWith("/"));
  return found ?? base;
};
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "cloudflare:workers"
      ? { url: "txasm-test:cloudflare-workers", shortCircuit: true }
      : specifier.startsWith("~/")
        ? next(fromApp(specifier).href, context)
        : next(specifier, context),
  load: (url, context, next) =>
    // A route's stylesheet imports are the bundler's; a test has no use for them.
    url.endsWith(".css")
      ? { format: "module", source: "export default {};", shortCircuit: true }
      : url === "txasm-test:cloudflare-workers"
        ? {
            format: "module",
            source:
              "export const env = globalThis.__txasmTestEnv; export const waitUntil = (promise) => promise;",
            shortCircuit: true,
          }
        : next(url, context),
});

export const ORIGIN = "http://localhost:5173";
export const EDITION = "ed-csv";
let mf: Miniflare;
export let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
const cookies: Record<string, string> = {};

export const asRouteContext = () => {
  const context = new RouterContextProvider();
  context.set(cloudflareContext, { env: workerEnv as unknown as Env, ctx: {} as ExecutionContext });
  return context;
};
export const request = (path: string, who?: string, init: RequestInit = {}) =>
  new Request(`${ORIGIN}${path}`, {
    ...init,
    headers: { ...(who ? { cookie: cookies[who] } : {}), ...(init.headers as object) },
  });

// What a loader or action threw as a Response (a redirect, a 403), or undefined when it threw something else.
export async function refusal(run: () => unknown): Promise<Response | undefined> {
  try {
    await run();
  } catch (error) {
    return error instanceof Response ? error : undefined;
  }
  return undefined;
}

// Two signed-in accounts (admin and reader), and one meeting with a paid registration and an abstract whose text
// opens like a spreadsheet formula. Called once at the top of each route test file.
export function setUpRouteHarness() {
  before(async () => {
    mf = new Miniflare({
      modules: true,
      script: "export default { fetch() { return new Response('ok') } }",
      d1Databases: ["DB"],
      r2Buckets: ["UPLOADS", "BOOKS"],
    });
    db = await mf.getD1Database("DB");
    await applyMigrations(db);
    Object.assign(workerEnv, {
      DB: db,
      UPLOADS: workerdBucket((await mf.getR2Bucket("UPLOADS")) as unknown as R2Bucket),
      BOOKS: workerdBucket((await mf.getR2Bucket("BOOKS")) as unknown as R2Bucket),
      BETTER_AUTH_URL: ORIGIN,
      BETTER_AUTH_SECRET: "test-secret-for-the-route-tests-0123456789",
      ADMIN_EMAIL: "admin@example.com",
      ACCESS_DEV_BYPASS: "1",
    });
    const auth = await import("../app/lib/auth.server");
    const ctx = await (await auth.getAuth(workerEnv as unknown as Env)).$context;
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(ctx.secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    for (const who of ["admin", "reader"]) {
      const user = await ctx.internalAdapter.createUser(
        { email: `${who}@example.com`, name: who, emailVerified: true },
        { method: "magic-link" },
      );
      const session = await ctx.internalAdapter.createSession(user.id);
      const signature = btoa(
        String.fromCharCode(
          ...new Uint8Array(
            await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(session.token)),
          ),
        ),
      );
      cookies[who] =
        `${ctx.authCookies.sessionToken.name}=${encodeURIComponent(`${session.token}.${signature}`)}`;
    }

    // One meeting with a paid registration and an abstract whose text opens like a spreadsheet formula.
    const { getDataAccess } = await import("../app/lib/data-access");
    const da = getDataAccess(workerEnv as unknown as Env);
    const admin = { userId: "admin", grants: [{ role: "admin", editionId: null }] } as never;
    await db
      .prepare(
        "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES (?, 'csv-2027', 'CSV meeting', 'spring', 2027, 'registration_open', 1, 1)",
      )
      .bind(EDITION)
      .run();
    const fee = await da.registrationCategories.create(admin, EDITION, {
      kind: "attendance",
      label: "Student",
      amountCents: 0,
    });
    const reader = (await db
      .prepare("SELECT id FROM user WHERE email = 'reader@example.com'")
      .first<{ id: string }>())!;
    await da.registrations.register({ userId: reader.id, grants: [] } as never, EDITION, {
      categoryId: fee.id,
      firstName: '=HYPERLINK("http://evil.example")',
      lastName: "Quillfeather",
      email: "formula@example.com",
      institution: "+1+1 University",
      photoOk: true,
      conductAgreed: true,
      refundPolicyAgreed: true,
    });
    await db.prepare("UPDATE registration SET payment_status = 'paid'").run();
    await da.memberships.rebuild(admin);
    await db
      .prepare(
        "INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES ('a-f', ?, ?, '=cmd|calc', 'accepted', 1, 1)",
      )
      .bind(EDITION, reader.id)
      .run();
  });

  after(async () => {
    await mf?.dispose();
  });
}
