import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { Miniflare } from "miniflare";
import { RouterContextProvider } from "react-router";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { applyMigrations } from "./d1";

// The route handlers themselves, called with a Request as the Worker would: the CSV exports' guards and their
// formula escaping, the payment webhook, a refused document upload, the security headers and the private-path
// list. Signed-in requests carry a real Better Auth session cookie over a real D1 (as session.test.ts does), and
// the admin ones come from localhost, where ACCESS_DEV_BYPASS stands in for Cloudflare Access.
//
// auth.server.ts reads env from cloudflare:workers, which Node cannot load, so the test serves that module itself.
const workerEnv: Record<string, unknown> = {};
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

const ORIGIN = "http://localhost:5173";
const EDITION = "ed-csv";
let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
const cookies: Record<string, string> = {};

const asRouteContext = () => {
  const context = new RouterContextProvider();
  context.set(cloudflareContext, { env: workerEnv as unknown as Env, ctx: {} as ExecutionContext });
  return context;
};
const request = (path: string, who?: string, init: RequestInit = {}) =>
  new Request(`${ORIGIN}${path}`, {
    ...init,
    headers: { ...(who ? { cookie: cookies[who] } : {}), ...(init.headers as object) },
  });

// What a loader or action threw as a Response (a redirect, a 403), or undefined when it threw something else.
async function refusal(run: () => unknown): Promise<Response | undefined> {
  try {
    await run();
  } catch (error) {
    return error instanceof Response ? error : undefined;
  }
  return undefined;
}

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
    UPLOADS: await mf.getR2Bucket("UPLOADS"),
    BOOKS: await mf.getR2Bucket("BOOKS"),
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

// ---- The CSV exports -------------------------------------------------------------------------------------------

const EXPORTS = [
  {
    name: "members",
    file: "../app/routes/admin.members.export",
    path: "/admin/members/export",
    params: {},
  },
  {
    name: "registrations",
    file: "../app/routes/admin.editions.$editionId.registrations.export",
    path: `/admin/editions/${EDITION}/registrations/export`,
    params: { editionId: EDITION },
  },
  {
    name: "abstracts",
    file: "../app/routes/admin.editions.$editionId.abstracts.export",
    path: `/admin/editions/${EDITION}/abstracts/export`,
    params: { editionId: EDITION },
  },
  {
    name: "judging results",
    file: "../app/routes/admin.editions.$editionId.judging.results.export",
    path: `/admin/editions/${EDITION}/judging/results/export`,
    params: { editionId: EDITION },
  },
];

async function exported(entry: (typeof EXPORTS)[number], who?: string) {
  const { loader } = await import(entry.file);
  return loader({
    request: request(entry.path, who),
    params: entry.params,
    context: asRouteContext(),
  } as never) as Promise<Response>;
}

for (const entry of EXPORTS) {
  test(`the ${entry.name} export sends a signed-out visitor to sign in and refuses a reader`, async () => {
    const signedOut = await refusal(() => exported(entry));
    assert.ok(signedOut, "a Response is thrown");
    assert.ok(signedOut.status >= 300 && signedOut.status < 400);
    assert.match(signedOut.headers.get("location") ?? "", /sign-in|login/);

    const reader = await refusal(() => exported(entry, "reader"));
    assert.equal(reader?.status, 403);
  });

  test(`the ${entry.name} export is a no-store CSV file for an admin`, async () => {
    const response = await exported(entry, "admin");
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /^text\/csv/);
    assert.match(response.headers.get("content-disposition") ?? "", /attachment/);
    assert.match(response.headers.get("cache-control") ?? "", /no-store|private/);
    assert.ok((await response.text()).endsWith("\r\n"));
  });
}

test("a cell that opens like a formula is written with a leading apostrophe in every export that holds one", async () => {
  const registrations = await (await exported(EXPORTS[1]!, "admin")).text();
  assert.match(registrations, /'=HYPERLINK/);
  assert.match(registrations, /'\+1\+1 University/);
  assert.doesNotMatch(registrations, /(^|,)=HYPERLINK/m);

  const members = await (await exported(EXPORTS[0]!, "admin")).text();
  assert.match(members, /'=HYPERLINK|'\+1\+1 University/);
  assert.doesNotMatch(members, /(^|,)[=+]/m);

  const abstracts = await (await exported(EXPORTS[2]!, "admin")).text();
  assert.match(abstracts, /'=cmd\|calc/);
});

// ---- The payment webhook ---------------------------------------------------------------------------------------

async function webhook(env: Record<string, unknown>, provider: string, init: RequestInit) {
  const { action } = await import("../app/routes/api.payments.$provider.webhook");
  const context = new RouterContextProvider();
  context.set(cloudflareContext, { env: env as unknown as Env, ctx: {} as ExecutionContext });
  return (await action({
    request: new Request(`${ORIGIN}/api/payments/${provider}/webhook`, { method: "POST", ...init }),
    params: { provider },
    context,
  } as never)) as Response;
}

test("the webhook answers 404 until PayPal is set up and for a provider the site does not use", async () => {
  assert.equal((await webhook(workerEnv, "paypal", { body: "{}" })).status, 404);
  const keyed = {
    ...workerEnv,
    PAYPAL_CLIENT_ID: "client",
    PAYPAL_CLIENT_SECRET: "secret",
    PAYPAL_WEBHOOK_ID: "WH-1",
  };
  assert.equal((await webhook(keyed, "stripe", { body: "{}" })).status, 404);
});

test("the webhook refuses a delivery with no PayPal signature headers, without asking PayPal", async () => {
  const keyed = {
    ...workerEnv,
    PAYPAL_CLIENT_ID: "client",
    PAYPAL_CLIENT_SECRET: "secret",
    PAYPAL_WEBHOOK_ID: "WH-1",
  };
  const realFetch = globalThis.fetch;
  let asked = 0;
  globalThis.fetch = (async () => {
    asked += 1;
    throw new Error("no network in this test");
  }) as typeof fetch;
  try {
    const unsigned = await webhook(keyed, "paypal", {
      body: JSON.stringify({ event_type: "PAYMENT.CAPTURE.COMPLETED" }),
    });
    assert.equal(unsigned.status, 400);
    const notJson = await webhook(keyed, "paypal", { body: "not json" });
    assert.equal(notJson.status, 400);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(asked, 0);
});

// ---- Security headers ------------------------------------------------------------------------------------------

test("a public page carries the security headers and a nonce-bound policy, and no noindex", async () => {
  const { withSecurityHeaders } = await import("../app/lib/security-headers");
  const page = withSecurityHeaders(
    new Response("<html></html>", { headers: { "content-type": "text/html" } }),
    new Request("https://txasm.org/meetings"),
    "YWJjMTIzbm9uY2UxMjM0NTY3ODk=",
  );
  assert.equal(page.headers.get("x-content-type-options"), "nosniff");
  const csp = page.headers.get("content-security-policy") ?? "";
  assert.match(csp, /default-src 'self'|default-src 'none'/);
  assert.match(csp, /'nonce-YWJjMTIzbm9uY2UxMjM0NTY3ODk='/);
  assert.match(csp, /frame-ancestors/);
  assert.match(csp, /object-src 'none'/);
  assert.equal(page.headers.get("x-robots-tag"), null);
  assert.ok(page.headers.get("referrer-policy"));
  assert.ok(page.headers.get("strict-transport-security"));
});

test("a private page is noindex, and a route's own policy is kept", async () => {
  const { withSecurityHeaders } = await import("../app/lib/security-headers");
  for (const path of ["/admin/members", "/account", "/judging", "/meetings/spring-2027/register"]) {
    const page = withSecurityHeaders(new Response("x"), new Request(`https://txasm.org${path}`));
    assert.equal(page.headers.get("x-robots-tag"), "noindex", path);
  }
  const own = withSecurityHeaders(
    new Response("x", { headers: { "content-security-policy": "sandbox" } }),
    new Request("https://txasm.org/documents/a/inline"),
  );
  assert.equal(own.headers.get("content-security-policy"), "sandbox");
});

// ---- Private paths ---------------------------------------------------------------------------------------------

test("every route whose loader or action needs a signed-in user is on the private-path list", async () => {
  const { isPrivatePath } = await import("../app/lib/site-meta");
  const { default: routes } = await import("../app/routes");
  type Entry = { path?: string; file: string; children?: Entry[] };
  const found: { path: string; file: string }[] = [];
  const walk = (entries: Entry[], base: string) => {
    for (const entry of entries) {
      const path = [base, entry.path].filter(Boolean).join("/");
      if (entry.path !== undefined) found.push({ path, file: entry.file });
      walk(entry.children ?? [], path);
    }
  };
  walk(routes as unknown as Entry[], "");
  assert.ok(found.length > 40);
  const GUARD = /\b(requireUser|requireActor|requireAdmin|requireChair|requireChairEdition)\(/;
  const guarded = found.filter(({ file }) => GUARD.test(readFileSync(`app/${file}`, "utf8")));
  assert.ok(guarded.length > 40);
  const missing = guarded
    .map(({ path }) => `/${path}`.replace(/:[A-Za-z]+/g, "x").replace(/\*/g, "x"))
    .filter((path) => !isPrivatePath(path));
  assert.deepEqual(missing, []);
});

// ---- Document upload -------------------------------------------------------------------------------------------

async function upload(file: File, fields: Record<string, string> = {}) {
  const { action } = await import("../app/routes/admin.documents");
  const form = new FormData();
  form.set("intent", "create");
  form.set("category", "newsletter");
  form.set("title", "A newsletter");
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  form.set("file", file);
  return action({
    request: request("/admin/documents", "admin", { method: "POST", body: form }),
    params: {},
    context: asRouteContext(),
  } as never) as Promise<{ error?: string } | Response>;
}
const documents = async () =>
  (await db.prepare("SELECT COUNT(*) AS n FROM document").first<{ n: number }>())?.n;
const stored = async () => (await (workerEnv.UPLOADS as R2Bucket).list()).objects.length;

test("a document upload that is not a PDF is refused, and nothing is stored", async () => {
  const before = [await documents(), await stored()];
  const text = await upload(new File(["just text"], "notes.txt", { type: "text/plain" }));
  assert.ok(!(text instanceof Response) && text.error, "a plain-text file is refused");
  assert.match(text.error ?? "", /PDF/);

  // Declares itself a PDF but is not one: the first bytes decide.
  const lie = await upload(
    new File(["<html><script>alert(1)</script></html>"], "x.pdf", { type: "application/pdf" }),
  );
  assert.ok(!(lie instanceof Response) && lie.error);
  assert.match(lie.error ?? "", /PDF/);

  // A PDF is not an image for the brand-image category.
  const wrongCategory = await upload(
    new File(["%PDF-1.7 x"], "logo.pdf", { type: "application/pdf" }),
    { category: "brand_image" },
  );
  assert.ok(!(wrongCategory instanceof Response) && wrongCategory.error);
  assert.deepEqual([await documents(), await stored()], before);
});

test("a document upload needs an admin", async () => {
  const { action } = await import("../app/routes/admin.documents");
  const form = new FormData();
  form.set("file", new File(["%PDF-1.7 x"], "a.pdf", { type: "application/pdf" }));
  const refused = await refusal(() =>
    action({
      request: request("/admin/documents", "reader", { method: "POST", body: form }),
      params: {},
      context: asRouteContext(),
    } as never),
  );
  assert.equal(refused?.status, 403);
});

// ---- The contact form's mail --------------------------------------------------------------------------------------

test("a contact message is kept and the visitor thanked when the branch's copy cannot be mailed", async () => {
  const { getDataAccess } = await import("../app/lib/data-access");
  const { submitContactForm } = await import("../app/lib/contact-form.server");
  const da = getDataAccess(workerEnv as unknown as Env);
  await da.settings.update(
    { userId: "admin", grants: [{ role: "admin", editionId: null }] } as never,
    {
      contactEmail: "branch@example.com",
    },
  );
  const sent: unknown[] = [];
  const env = {
    ...workerEnv,
    EMAIL_ENABLED: "true",
    EMAIL_FROM: "no-reply@txasm.org",
    SEND_EMAIL: {
      send: async (message: unknown) => {
        sent.push(message);
        throw Object.assign(new Error("sender not verified"), { code: "E_SENDER_NOT_VERIFIED" });
      },
    },
  } as unknown as Env;
  const form = new FormData();
  form.set("name", "Zed Quill");
  form.set("email", "zed@example.com");
  form.set("message", "A question about the meeting.");
  const result = await submitContactForm(
    env,
    new Request(`${ORIGIN}/contact`, {
      method: "POST",
      headers: { "CF-Connecting-IP": "198.51.100.9" },
    }),
    form,
  );
  assert.equal(sent.length, 1, "the mail was tried");
  assert.equal(result.status, 200);
  const stored = await db
    .prepare("SELECT COUNT(*) AS n FROM contact_message WHERE email = 'zed@example.com'")
    .first<{ n: number }>();
  assert.equal(stored?.n, 1);
});
