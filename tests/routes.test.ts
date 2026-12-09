import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { Miniflare } from "miniflare";
import { RouterContextProvider } from "react-router";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { applyMigrations } from "./d1";
import { workerdBucket } from "./r2";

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

test("the registrations file names its currency and writes statuses as the page does", async () => {
  const [head, row] = (await (await exported(EXPORTS[1]!, "admin")).text()).split("\r\n");
  const columns = head!.split(",");
  const cells = row!.split(",");
  const cell = (name: string) => cells[columns.indexOf(name)];
  assert.equal(cell("Total"), "0.00");
  assert.equal(cell("Currency"), "USD");
  assert.equal(cell("Status"), "Active");
  assert.equal(cell("Payment"), "Paid");
});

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

test("removing a document whose file cannot be deleted keeps the row, and a retry removes both", async () => {
  const { action } = await import("../app/routes/admin.documents");
  const made = await upload(new File(["%PDF-1.7 x"], "keep.pdf", { type: "application/pdf" }), {
    title: "Keep until the file goes",
  });
  assert.ok(made instanceof Response, "the upload redirects");
  const row = (await db
    .prepare("SELECT id, r2_key FROM document WHERE title = 'Keep until the file goes'")
    .first<{ id: string; r2_key: string }>())!;
  const bucket = workerEnv.UPLOADS as R2Bucket;
  const remove = () => {
    const body = new URLSearchParams({ intent: "remove", documentId: row.id });
    return action({
      request: request("/admin/documents", "admin", { method: "POST", body }),
      params: {},
      context: asRouteContext(),
    } as never) as Promise<{ error?: string } | Response>;
  };
  workerEnv.UPLOADS = {
    delete: () => Promise.reject(new Error("bucket down")),
  } as unknown as R2Bucket;
  try {
    const failed = await remove();
    assert.ok(!(failed instanceof Response) && failed.error, "the admin is told");
    assert.match(failed.error, /could not be deleted/);
    assert.ok(await db.prepare("SELECT id FROM document WHERE id = ?").bind(row.id).first());
    assert.ok(await bucket.head(row.r2_key), "the file is still there with its row");
  } finally {
    workerEnv.UPLOADS = bucket;
  }
  const done = await remove();
  assert.ok(done instanceof Response, JSON.stringify(done));
  assert.equal(await db.prepare("SELECT id FROM document WHERE id = ?").bind(row.id).first(), null);
  assert.equal(await bucket.head(row.r2_key), null);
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

// The prefetch rules take path prefixes only, so a private pattern such as /meetings/*/register is kept out of them by the
// links themselves: each link to a registration page says data-no-prefetch.
test("every link to a meeting's registration page opts out of the hover prefetch", async () => {
  const { readdirSync } = await import("node:fs");
  const { join } = await import("node:path");
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? files(join(dir, entry.name))
        : entry.name.endsWith(".tsx")
          ? [join(dir, entry.name)]
          : [],
    );
  const links: string[] = [];
  for (const file of files(new URL("../app", import.meta.url).pathname)) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      if (!/\bto=\{`\/meetings\/\$\{[^}]+\}\/register`\}/.test(line)) return;
      links.push(file);
      const element = lines.slice(Math.max(0, i - 3), i + 4).join("\n");
      assert.match(element, /data-no-prefetch/, `${file}:${i + 1}`);
    });
  }
  // The meeting band (home and meetings), the later meetings on the meetings page and the payment page.
  assert.ok(links.length >= 3, "the scan found the registration links");
});

// A published document is a public file, so an address that asks for it in a flood is stopped (429) before a row or an
// object is read; a browser keeps what it got for five minutes.
test("a document view is rate limited per address and a published one is cached by the browser", async () => {
  const { serveDocument } = await import("../app/lib/serve-document.server");
  await (workerEnv.UPLOADS as R2Bucket).put("limit.pdf", "%PDF-1.7 x");
  await db
    .prepare(
      "INSERT INTO document (id, category, status, source, title, r2_key, file_name, slug, created_at, updated_at) VALUES ('d-limit', 'other', 'published', 'uploaded', 'Limit', 'limit.pdf', 'limit.pdf', 'limit-doc', 1, 1)",
    )
    .run();
  let hits = 0;
  const limited = {
    ...workerEnv,
    RATE_LIMITER: {
      idFromName: (name: string) => name,
      get: () => ({
        hit: async () => ({
          ok: ++hits <= 2,
          used: hits,
          limit: 2,
          retryAfterSeconds: 60,
          window: 60,
        }),
      }),
    },
  } as unknown as Env;
  const view = () =>
    serveDocument(request("/documents/limit-doc/inline"), limited, "limit-doc", "inline").then(
      (response) => response,
      (thrown) => thrown as Response,
    );
  const first = await view();
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("cache-control"), "public, max-age=300");
  assert.equal((await view()).status, 200);
  const third = await view();
  assert.equal(third.status, 429);
  assert.equal(third.headers.get("retry-after"), "60");
});

// A PDF viewer reads the pages it shows and a browser asks again with the ETag it holds, so a document answers a byte
// range with 206 and a held ETag with 304 (site-runtime's r2ObjectResponse), keeping the document's own headers.
test("a document answers a byte range and an ETag the browser already holds", async () => {
  const { serveDocument } = await import("../app/lib/serve-document.server");
  await (workerEnv.UPLOADS as R2Bucket).put("range.pdf", "%PDF-1.7 0123456789");
  await db
    .prepare(
      "INSERT INTO document (id, category, status, source, title, r2_key, file_name, slug, created_at, updated_at) VALUES ('d-range', 'other', 'published', 'uploaded', 'Range', 'range.pdf', 'range.pdf', 'range-doc', 1, 1)",
    )
    .run();
  const open = {
    ...workerEnv,
    RATE_LIMITER: {
      idFromName: (name: string) => name,
      get: () => ({
        hit: async () => ({ ok: true, used: 1, limit: 99, retryAfterSeconds: 60, window: 60 }),
      }),
    },
  } as unknown as Env;
  const view = (headers: Record<string, string> = {}) =>
    serveDocument(
      new Request("https://txasm.test/documents/range-doc/inline", { headers }),
      open,
      "range-doc",
      "inline",
    );
  const whole = await view();
  assert.equal(whole.status, 200);
  const etag = whole.headers.get("etag");
  assert.ok(etag, "the file carries its ETag");
  await whole.arrayBuffer();

  const part = await view({ range: "bytes=0-3" });
  assert.equal(part.status, 206);
  assert.equal(await part.text(), "%PDF");
  assert.equal(part.headers.get("content-range"), "bytes 0-3/19");
  assert.equal(part.headers.get("cache-control"), "public, max-age=300");

  const held = await view({ "if-none-match": etag });
  assert.equal(held.status, 304);

  // A row whose file the bucket no longer holds is a 404.
  await (workerEnv.UPLOADS as R2Bucket).delete("range.pdf");
  assert.equal((await view()).status, 404);
});

// ---- Cron, the feed, the payment return and the book's PDF ----------------------------------------------------------

test("the cron lists the minute and daily jobs, and the daily retention job prunes", async () => {
  const { cronJobs, allCronJobs } = await import("../app/lib/cron.server");
  const env = workerEnv as unknown as Env;
  const jobs = cronJobs(env);
  assert.deepEqual(Object.keys(jobs).sort(), ["* * * * *", "0 3 * * *"]);
  const names = allCronJobs(env).map((job) => job.name);
  for (const name of ["rerender-stale", "page-dates", "retention"]) {
    assert.ok(names.includes(name), `${name} is scheduled`);
  }
  assert.equal(new Set(names).size, names.length, "no job is listed twice");
  await db
    .prepare(
      "INSERT INTO contact_message (id, name, email, message, created_at) VALUES ('cm-cron', 'A', 'a@example.com', 'm', 1)",
    )
    .run();
  const retention = jobs["0 3 * * *"].find((job) => job.name === "retention")!;
  await retention.run(new AbortController().signal, { startedAt: Date.now() });
  assert.equal(
    await db.prepare("SELECT id FROM contact_message WHERE id = 'cm-cron'").first(),
    null,
    "the retention job deleted the old message",
  );
});

test("the feed lists the newest published documents and nothing unpublished", async () => {
  await db.batch([
    db.prepare(
      "INSERT INTO document (id, category, status, source, title, r2_key, file_name, slug, year, created_at, updated_at) VALUES ('d-rss1', 'newsletter', 'published', 'uploaded', 'Spring newsletter', 'rss1.pdf', 'rss1.pdf', 'spring-news', 2027, 5, 5)",
    ),
    db.prepare(
      "INSERT INTO document (id, category, status, source, title, r2_key, file_name, slug, year, created_at, updated_at) VALUES ('d-rss2', 'newsletter', 'draft', 'uploaded', 'Hidden draft', 'rss2.pdf', 'rss2.pdf', 'hidden-draft', 2027, 6, 6)",
    ),
  ]);
  const { loader } = await import("../app/routes/rss");
  const response = (await loader({
    request: request("/rss.xml"),
    params: {},
    context: asRouteContext(),
  } as never)) as Response;
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /application\/rss\+xml/);
  const xml = await response.text();
  assert.match(xml, /Spring newsletter/);
  assert.match(xml, /\/newsletters\/spring-news/);
  assert.doesNotMatch(xml, /Hidden draft/);
});

async function paymentRoute() {
  const reader = (await db
    .prepare("SELECT id FROM user WHERE email = 'reader@example.com'")
    .first<{ id: string }>())!;
  const admin = (await db
    .prepare("SELECT id FROM user WHERE email = 'admin@example.com'")
    .first<{ id: string }>())!;
  const add = (id: string, payer: string) =>
    db
      .prepare(
        "INSERT INTO payment (id, edition_id, payer_id, provider, provider_order_id, amount_cents, status, created_at, updated_at) VALUES (?, ?, ?, 'paypal', ?, 0, 'created', 1, 1)",
      )
      .bind(id, EDITION, payer, `ORD-${id}`)
      .run();
  const route = await import("../app/routes/meetings.$slug.register.payment");
  const params = { slug: "csv-2027" };
  const post = (who: string, paymentId: string, intent?: string) =>
    route.action({
      request: request(`/meetings/csv-2027/register/payment?payment=${paymentId}`, who, {
        method: "POST",
        body: new URLSearchParams(intent ? { intent } : {}),
      }),
      params,
      context: asRouteContext(),
    } as never) as Promise<Response>;
  return { reader: reader.id, admin: admin.id, add, route, params, post };
}

test("the payment return page needs a sign-in, shows a canceled return, and 404s an unknown meeting", async () => {
  const { route, params } = await paymentRoute();
  const load = (path: string, who?: string, p: object = params) =>
    route.loader({ request: request(path, who), params: p, context: asRouteContext() } as never);
  const signedOut = await refusal(() => load("/meetings/csv-2027/register/payment"));
  assert.ok(signedOut, "a signed-out visitor is sent to sign in");
  assert.deepEqual(await load("/meetings/csv-2027/register/payment", "reader"), {
    canceled: false,
  });
  assert.deepEqual(await load("/meetings/csv-2027/register/payment?canceled=1", "reader"), {
    canceled: true,
  });
  const missing = await refusal(() =>
    load("/meetings/nope/register/payment", "reader", { slug: "nope" }),
  );
  assert.equal(missing?.status, 404);
});

test("the payment return action is the payer's own: another account and an unknown attempt are a 404", async () => {
  const { reader, admin, add, post } = await paymentRoute();
  await add("pay-own", reader);
  await add("pay-cancel", reader);
  await add("pay-theirs", admin);

  assert.equal((await refusal(() => post("reader", "pay-theirs")))?.status, 404);
  assert.equal((await refusal(() => post("reader", "pay-unknown")))?.status, 404);
  assert.equal((await refusal(() => post("reader", "")))?.status, 404);

  // Canceling records the cancel and shows it on the registration page.
  const canceled = await post("reader", "pay-cancel", "cancel");
  assert.equal(canceled.status, 302);
  assert.equal(canceled.headers.get("location"), "/meetings/csv-2027/register?payment=canceled");
  assert.equal(
    (
      await db
        .prepare("SELECT status FROM payment WHERE id = 'pay-cancel'")
        .first<{ status: string }>()
    )?.status,
    "failed",
  );
  // With no payment provider switched on the attempt cannot be captured, so it is stale, not paid.
  const stale = await post("reader", "pay-own");
  assert.equal(stale.headers.get("location"), "/meetings/csv-2027/register?payment=stale");
  // The other account's attempt was never touched.
  assert.equal(
    (
      await db
        .prepare("SELECT status FROM payment WHERE id = 'pay-theirs'")
        .first<{ status: string }>()
    )?.status,
    "created",
  );
});

test("publishing a book freezes its HTML and reports the PDF pending when Browser Rendering is not there", async () => {
  const { getDataAccess } = await import("../app/lib/data-access");
  const { publishArrangedBook } = await import("../app/lib/book-pdf.server");
  const env = workerEnv as unknown as Env;
  const da = getDataAccess(env);
  const adminId = (await db
    .prepare("SELECT id FROM user WHERE email = 'admin@example.com'")
    .first<{ id: string }>())!.id;
  const admin = { userId: adminId, grants: [{ role: "admin", editionId: null }] } as never;
  await da.books.generate(admin, EDITION);
  const outcome = await publishArrangedBook(env, da, admin, EDITION, ORIGIN);
  assert.equal(outcome, "pending");
  const book = await da.books.get(admin, EDITION);
  assert.ok(book?.publishedAt, "the arranged HTML is frozen even though the PDF is not made");
  const doc = await db
    .prepare("SELECT gen_status FROM document WHERE edition_id = ? AND category = 'abstract_book'")
    .bind(EDITION)
    .first<{ gen_status: string }>();
  assert.equal(doc?.gen_status, "failed");
});

test("Sent Email searches every logged mail, pages it, and says no match rather than none sent", async () => {
  const { loader } = await import("../app/routes/admin.editions.$editionId.emails");
  const insert = db.prepare(
    "INSERT INTO sent_email (id, edition_id, kind, to_email, subject, outcome, created_at) VALUES (?, ?, 'presenter_reminder', ?, 'Reminder', 'sent', ?)",
  );
  await db.batch(
    Array.from({ length: 230 }, (_, i) =>
      insert.bind(`se-${i}`, EDITION, `person${i}@example.com`, 1_000 + i),
    ),
  );
  const load = (query: string) =>
    loader({
      request: request(`/admin/editions/${EDITION}/emails${query}`, "admin"),
      params: { editionId: EDITION },
      context: asRouteContext(),
    } as never);
  const everything = await load("");
  assert.equal(everything.total, 230);
  assert.equal(everything.counts.all, 230);
  assert.equal(everything.rows.length, 50);
  // The earliest mail, older than the latest 200, is still found.
  const earliest = await load("?q=person0@example.com");
  assert.deepEqual(
    earliest.rows.map((row) => row.toEmail),
    ["person0@example.com"],
  );
  const none = await load("?q=nobody");
  assert.equal(none.rows.length, 0);
  assert.equal(none.logged, 230);
});

test("My Registrations answers an unknown intent with 400", async () => {
  const { action } = await import("../app/routes/my.registrations");
  const result = (await action({
    request: request("/my/registrations", "reader", {
      method: "POST",
      body: new URLSearchParams({ intent: "drop" }),
    }),
    params: {},
    context: asRouteContext(),
  } as never)) as { init: { status: number } | null };
  assert.equal(result.init?.status, 400);
});

test("the account page answers an unknown intent with 400 and signs no device out", async () => {
  const { action } = await import("../app/routes/account");
  const result = (await action({
    request: request("/account", "reader", {
      method: "POST",
      body: new URLSearchParams({ intent: "rename-everything", session: "" }),
    }),
    params: {},
    context: asRouteContext(),
  } as never)) as { init: { status: number } | null };
  assert.equal(result.init?.status, 400);
});

test("My Record answers an unknown intent with 400", async () => {
  const { action } = await import("../app/routes/my.record");
  const result = (await action({
    request: request("/my/record", "reader", {
      method: "POST",
      body: new URLSearchParams({ intent: "drop" }),
    }),
    params: {},
    context: asRouteContext(),
  } as never)) as { init: { status: number } | null };
  assert.equal(result.init?.status, 400);
});

test("the payment return action refuses a body over the form limit before taking any money", async () => {
  const { route, params } = await paymentRoute();
  const { FORM_LIMIT } = await import("../app/lib/form.server");
  const refused = await refusal(() =>
    route.action({
      request: request("/meetings/csv-2027/register/payment?payment=pay-own", "reader", {
        method: "POST",
        body: new URLSearchParams({ intent: "x".repeat(FORM_LIMIT + 1) }),
      }),
      params,
      context: asRouteContext(),
    } as never),
  );
  assert.equal(refused?.status, 413);
});

test("My Abstracts says an abstract was withdrawn after the edit page withdraws it", async () => {
  const { justDid } = await import("../app/routes/my.abstracts");
  const mine = [{ id: "a1" }];
  assert.equal(justDid(new URLSearchParams("withdrawn=a1"), mine), "Your abstract was withdrawn.");
  assert.equal(justDid(new URLSearchParams("withdrawn=someone-else"), mine), null);
});

test("an award page says a recipient was added, and removes its own award", async () => {
  await db
    .prepare(
      "INSERT INTO award (id, slug, name, created_at, updated_at) VALUES ('aw-route', 'route-award', 'Route Award', 1, 1)",
    )
    .run();
  const { action } = await import("../app/routes/admin.awards.$slug");
  const post = (fields: Record<string, string>) =>
    action({
      request: request("/admin/awards/route-award", "admin", {
        method: "POST",
        body: new URLSearchParams(fields),
      }),
      params: { slug: "route-award" },
      context: asRouteContext(),
    } as never);
  const added = (await post({
    intent: "recipient-create",
    personName: "Ada Author",
    year: "2027",
  })) as { ok?: string };
  assert.equal(added.ok, "Recipient added.");
  const removed = (await post({ intent: "remove" })) as Response;
  assert.equal(removed.headers.get("location"), "/admin/awards");
  assert.equal(await db.prepare("SELECT id FROM award WHERE id = 'aw-route'").first(), null);
});

test("the documents and awards pages answer an unknown intent with 400", async () => {
  for (const [file, path] of [
    ["../app/routes/admin.documents", "/admin/documents"],
    ["../app/routes/admin.awards", "/admin/awards"],
  ] as const) {
    const { action } = await import(file);
    const result = (await action({
      request: request(path, "admin", {
        method: "POST",
        body: new URLSearchParams({ intent: "x" }),
      }),
      params: {},
      context: asRouteContext(),
    } as never)) as { init: { status: number } | null };
    assert.equal(result.init?.status, 400, path);
  }
});

test("the add forms on Fees, Abstract Categories and Roles say what they added, and a stale speaker role is refused", async () => {
  const post = async (file: string, path: string, fields: Record<string, string>) => {
    const { action } = await import(file);
    return action({
      request: request(path, "admin", { method: "POST", body: new URLSearchParams(fields) }),
      params: { editionId: EDITION },
      context: asRouteContext(),
    } as never);
  };
  const base = `/admin/editions/${EDITION}`;
  assert.deepEqual(
    await post("../app/routes/admin.editions.$editionId.categories", `${base}/categories`, {
      intent: "create",
      kind: "attendance",
      label: "Student",
      fee: "30",
    }),
    { ok: "Fee added.", added: true },
  );
  assert.deepEqual(
    await post(
      "../app/routes/admin.editions.$editionId.abstract-categories",
      `${base}/abstract-categories`,
      { intent: "create", name: "Virology" },
    ),
    { ok: "Category added.", added: true },
  );
  assert.deepEqual(
    await post("../app/routes/admin.editions.$editionId.roles", `${base}/roles`, {
      intent: "grant",
      email: "reader@example.com",
      role: "judge",
    }),
    { ok: "Judge (student awards) added.", added: true },
  );
  assert.deepEqual(
    await post("../app/routes/admin.editions.$editionId.speakers", `${base}/speakers`, {
      intent: "create",
      name: "Dr. Rivera",
      role: "emperor",
    }),
    { error: "Choose a role from the list." },
  );
});

test("the check-in scanner names a refused camera, a missing one and any other fault apart", async () => {
  const { cameraProblem } = await import("../app/components/code-scanner");
  const named = (name: string) => Object.assign(new Error("x"), { name });
  assert.match(cameraProblem(named("NotAllowedError")), /Allow camera access/);
  assert.match(cameraProblem(named("NotFoundError")), /No camera was found/);
  assert.match(cameraProblem(named("AbortError")), /did not start/);
});

test("Messages answers an unknown intent with 400, and an unknown person is a 404", async () => {
  const { action } = await import("../app/routes/admin.messages");
  const result = (await action({
    request: request("/admin/messages", "admin", {
      method: "POST",
      body: new URLSearchParams({ id: "m-1" }),
    }),
    params: {},
    context: asRouteContext(),
  } as never)) as { init: { status: number } | null };
  assert.equal(result.init?.status, 400);

  const person = await import("../app/routes/admin.people.$id");
  const missing = await refusal(() =>
    person.loader({
      request: request("/admin/people/nobody", "admin"),
      params: { id: "nobody" },
      context: asRouteContext(),
    } as never),
  );
  assert.equal(missing?.status, 404);
});
