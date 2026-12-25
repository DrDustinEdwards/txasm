import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RouterContextProvider } from "react-router";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import {
  EDITION,
  ORIGIN,
  asRouteContext,
  db,
  refusal,
  request,
  setUpRouteHarness,
  workerEnv,
} from "./route-harness";

// The route handlers themselves: the CSV exports' guards and their formula escaping, the payment webhook, a refused
// document upload, the security headers and the private-path list, the document views, the cron, the feed, the
// payment return and the book's PDF. What the forms answer is route-forms.test.ts.
setUpRouteHarness();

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
    name: "payments",
    file: "../app/routes/admin.editions.$editionId.payments.export",
    path: `/admin/editions/${EDITION}/payments/export`,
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

  const abstracts = await (
    await exported(
      EXPORTS.find((e) => e.name === "abstracts")!,
      "admin",
    )
  ).text();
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
  const GUARD =
    /\b(requireUser|requireActor|requireAdmin|requireArea|requireAreaEdition|requireRegistrations|requireRegistrationsEdition|requireChair|requireChairEdition)\(/;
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

test("the cron lists the minute, daily and weekly jobs, and the daily retention job prunes", async () => {
  const { cronJobs, allCronJobs } = await import("../app/lib/cron.server");
  const env = workerEnv as unknown as Env;
  const jobs = cronJobs(env);
  assert.deepEqual(Object.keys(jobs).sort(), ["* * * * *", "0 3 * * *", "0 3 * * 1"]);
  // Each list's cron is a trigger the Worker really has, or its jobs never run.
  const crons = /"crons":\s*\[([^\]]*)\]/.exec(readFileSync("wrangler.jsonc", "utf8"))?.[1] ?? "";
  assert.deepEqual(
    [...crons.matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort(),
    Object.keys(jobs).sort(),
  );
  assert.deepEqual(
    jobs["0 3 * * 1"].map((job) => [job.name, job.everyMinutes]),
    [["suppression-sync", 7 * 24 * 60]],
  );
  const names = allCronJobs(env).map((job) => job.name);
  for (const name of ["rerender-stale", "meeting-dates", "page-dates", "retention"]) {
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
  assert.deepEqual(await load("/meetings/csv-2027/register/payment?payment=p1", "reader"), {
    canceled: false,
  });
  assert.deepEqual(
    await load("/meetings/csv-2027/register/payment?payment=p1&canceled=1", "reader"),
    { canceled: true },
  );
  // Opened with no payment to finish, it goes back to the registration page.
  const bare = await refusal(() => load("/meetings/csv-2027/register/payment", "reader"));
  assert.equal(bare?.status, 302);
  assert.equal(bare?.headers.get("location"), "/meetings/csv-2027/register");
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

test("a published book's PDF is reported pending when Browser Rendering is not there, and can be made again", async () => {
  const { getDataAccess } = await import("../app/lib/data-access");
  const { makeBookPdf } = await import("../app/lib/book-pdf.server");
  const env = workerEnv as unknown as Env;
  const da = getDataAccess(env);
  const adminId = (await db
    .prepare("SELECT id FROM user WHERE email = 'admin@example.com'")
    .first<{ id: string }>())!.id;
  const admin = { userId: adminId, grants: [{ role: "admin", editionId: null }] } as never;
  await da.books.generate(admin, EDITION);
  await assert.rejects(makeBookPdf(env, da, admin, EDITION, ORIGIN), /Publish the book first/);
  await da.books.publish(admin, EDITION);
  assert.equal(await makeBookPdf(env, da, admin, EDITION, ORIGIN), "pending");
  assert.equal(await makeBookPdf(env, da, admin, EDITION, ORIGIN), "pending");
  const book = await da.books.get(admin, EDITION);
  assert.ok(book?.publishedAt, "the book is published even though the PDF is not made");
  const doc = await db
    .prepare("SELECT gen_status FROM document WHERE edition_id = ? AND category = 'abstract_book'")
    .bind(EDITION)
    .first<{ gen_status: string }>();
  assert.equal(doc?.gen_status, "failed");
});

test("a generated PDF replaces its file, keeps the one before when a render fails, and leaves no old file behind", async () => {
  const { getDataAccess } = await import("../app/lib/data-access");
  const { generatePdf } = await import("../app/lib/generated-pdf.server");
  const env = workerEnv as unknown as Env;
  const da = getDataAccess(env);
  const adminId = (await db
    .prepare("SELECT id FROM user WHERE email = 'admin@example.com'")
    .first<{ id: string }>())!.id;
  const admin = { userId: adminId, grants: [{ role: "admin", editionId: null }] } as never;
  const keys = async () =>
    (await env.BOOKS.list({ prefix: `editions/${EDITION}/program-` })).objects.map((o) => o.key);
  const run = (render: () => Promise<Uint8Array>) =>
    generatePdf(env, da, admin, {
      editionId: EDITION,
      category: "program",
      stem: "program",
      html: "<p>program</p>",
      origin: ORIGIN,
      what: "the program",
      fileName: () => "Program.pdf",
      render,
    });
  const row = () =>
    db
      .prepare(
        "SELECT gen_status, r2_key, generated_at FROM document WHERE edition_id = ? AND category = 'program'",
      )
      .bind(EDITION)
      .first<{ gen_status: string; r2_key: string; generated_at: number }>();

  assert.equal(await run(async () => new Uint8Array([1])), "ready");
  const first = await row();
  assert.equal(first?.gen_status, "ready");
  assert.deepEqual(await keys(), [first?.r2_key]);

  // The second file replaces the first: the row names it and the first is deleted.
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(await run(async () => new Uint8Array([2])), "ready");
  const second = await row();
  assert.notEqual(second?.r2_key, first?.r2_key);
  assert.deepEqual(await keys(), [second?.r2_key]);

  // A render that fails keeps the PDF made before, under its own time, and stores nothing.
  assert.equal(
    await run(async () => {
      throw new Error("no browser");
    }),
    "kept-previous",
  );
  const kept = await row();
  assert.equal(kept?.gen_status, "ready");
  assert.equal(kept?.r2_key, second?.r2_key);
  assert.equal(kept?.generated_at, second?.generated_at);
  assert.deepEqual(await keys(), [second?.r2_key]);

  // So does one that fails after a run that was cut off (the row left generating, past its five minutes).
  await db
    .prepare(
      "UPDATE document SET gen_status = 'generating', updated_at = updated_at - 600000 WHERE edition_id = ? AND category = 'program'",
    )
    .bind(EDITION)
    .run();
  const failing = () => Promise.reject(new Error("no browser"));
  assert.equal(await run(failing), "kept-previous");
  assert.equal((await row())?.gen_status, "ready");
  assert.equal((await row())?.r2_key, second?.r2_key);

  // With no PDF before it, a failed run is marked failed and the next one can start.
  await db
    .prepare("DELETE FROM document WHERE edition_id = ? AND category = 'program'")
    .bind(EDITION)
    .run();
  assert.equal(
    await run(async () => {
      throw new Error("no browser");
    }),
    "failed",
  );
  assert.equal((await row())?.gen_status, "failed");
});

test("the stored public pages are purged in the minute a meeting's abstracts go public or a window opens or closes", async () => {
  const { purgeWhenDatesPass } = await import("../app/lib/meeting-dates.server");
  const env = workerEnv as unknown as Env;
  const opens = Date.UTC(2031, 2, 1, 15, 0);
  const insert = db.prepare(
    "INSERT INTO edition (id, slug, name, season, year, status, abstracts_public_at, created_at, updated_at) VALUES (?, ?, ?, 'spring', ?, ?, ?, 1, 1)",
  );
  await db.batch([
    insert.bind("ed-open-a", "spring-2031", "2031 Spring Meeting", 2031, "scheduled", opens),
    // Not scheduled, so its date means nothing yet; and one with no date at all.
    insert.bind("ed-open-b", "spring-2032", "2032 Spring Meeting", 2032, "decisions", opens),
    insert.bind("ed-open-c", "spring-2033", "2033 Spring Meeting", 2033, "scheduled", null),
  ]);
  const purged: string[] = [];
  const purge = async (why: string) => purged.push(why) > 0;
  const at = (ms: number) => new Date(opens + ms);

  assert.equal(await purgeWhenDatesPass(env, at(-1_000), purge), 0, "before the date");
  assert.deepEqual(purged, []);
  assert.equal(await purgeWhenDatesPass(env, at(0), purge), 1, "at the date");
  assert.equal(purged.length, 1);
  assert.equal(await purgeWhenDatesPass(env, at(30_000), purge), 1, "within the minute after");
  purged.length = 0;
  assert.equal(await purgeWhenDatesPass(env, at(60_000), purge), 0, "a minute later it is done");
  assert.equal(await purgeWhenDatesPass(env, at(3_600_000), purge), 0);
  assert.deepEqual(purged, []);
  // A run that follows missed or failed ones goes back to the last good one, and no further than the day a page is stored.
  const hour = 3_600_000;
  assert.equal(await purgeWhenDatesPass(env, at(hour), purge, opens - 5_000), 1, "made up");
  assert.equal(await purgeWhenDatesPass(env, at(hour), purge, opens + 120_000), 0, "done since");
  assert.equal(await purgeWhenDatesPass(env, at(25 * hour), purge, opens - 5_000), 0, "expired");
  assert.equal(purged.length, 1);
  await assert.rejects(
    purgeWhenDatesPass(env, at(0), async () => false),
    /not purged/,
  );
  await assert.rejects(
    purgeWhenDatesPass(env, at(0), async () => null),
    /not purged/,
  );
  await db.prepare("DELETE FROM edition WHERE id IN ('ed-open-a','ed-open-b','ed-open-c')").run();

  // Each window's date, at the stage it matters in: an opening counts at its minute, a deadline once its minute is over.
  for (const [column, status, idle, after] of [
    ["registration_opens_at", "review", "complete", 0],
    ["registration_closes_at", "registration_open", "draft", 60_000],
    ["submission_opens_at", "submission_open", "registration_open", 0],
    ["submission_deadline", "submission_open", "review", 60_000],
  ] as const) {
    await db
      .prepare(
        `INSERT INTO edition (id, slug, name, season, year, status, ${column}, created_at, updated_at) VALUES ('ed-window', 'spring-2034', 'Window', 'spring', 2034, ?, ?, 1, 1)`,
      )
      .bind(status, opens)
      .run();
    assert.equal(await purgeWhenDatesPass(env, at(after - 1), purge), 0, `${column} not yet`);
    assert.equal(await purgeWhenDatesPass(env, at(after), purge), 1, `${column} passed`);
    assert.equal(await purgeWhenDatesPass(env, at(after + 60_000), purge), 0, `${column} once`);
    await db.prepare("UPDATE edition SET status = ? WHERE id = 'ed-window'").bind(idle).run();
    assert.equal(await purgeWhenDatesPass(env, at(after), purge), 0, `${column} while ${idle}`);
    await db.prepare("DELETE FROM edition WHERE id = 'ed-window'").run();
  }
});

// The daily Access drift check names its own site-runtime release; a bump of the site's pin moves it too.
test("the access drift check runs the site-runtime release the site pins", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const pinned = /site-runtime#(v[\d.]+)/.exec(read("../package.json"))?.[1];
  const checked = /site-runtime-ref: (\S+)/.exec(
    read("../.github/workflows/access-drift.yml"),
  )?.[1];
  assert.equal(checked, pinned);
});
