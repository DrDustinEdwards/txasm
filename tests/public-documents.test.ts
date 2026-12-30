import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { ValidationError } from "../app/lib/data-access";
import {
  asRouteContext,
  db,
  refusal,
  request,
  setUpRouteHarness,
  workerEnv,
} from "./route-harness";

// The documents and meetings the public reads: which meeting a document belongs to, when a document may be published,
// where a test meeting's file is hidden, and what an admin's rename, category, and stage changes may do.
setUpRouteHarness();

const admin = { userId: "admin", grants: [{ role: "admin", editionId: null }] } as never;
const data = async () => {
  const { getDataAccess } = await import("../app/lib/data-access");
  return getDataAccess(workerEnv as unknown as Env);
};
const refused = (run: Promise<unknown>, words: RegExp) =>
  assert.rejects(
    run,
    (error: Error) => error instanceof ValidationError && words.test(error.message),
  );
const edition = (id: string, slug: string, status: string, starts: number | null) => {
  const [season, year] = slug.split("-");
  return db
    .prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, meeting_starts_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1)",
    )
    .bind(id, slug, `${year} ${season} Meeting`, season, Number(year), status, starts)
    .run();
};

test("a test meeting's document opens only for its link and the people who run it", async () => {
  const da = await data();
  const made = await da.testMeetings.create(admin);
  const token = (await da.testMeetings.tokenFor(admin, made.id))!;
  await (workerEnv.BOOKS as R2Bucket).put("generated/t.pdf", "%PDF-1.7 test");
  await db
    .prepare(
      "INSERT INTO document (id, category, status, source, gen_status, title, edition_id, slug, r2_key, created_at, updated_at) VALUES ('doc-t', 'program', 'published', 'generated', 'ready', 'T', ?, 'test-program', 'generated/t.pdf', 1, 1)",
    )
    .bind(made.id)
    .run();
  const { testMeetingGuard } = await import("../app/lib/test-meeting-guard.server");
  const { loader } = await import("../app/routes/documents.$document.inline");
  const open = async (who?: string, cookie?: string) => {
    const args = {
      request: request(
        "/documents/test-program/inline",
        who,
        cookie ? { headers: { cookie } } : {},
      ),
      params: { document: "test-program" },
      context: asRouteContext(),
    } as never;
    let response: Response | undefined;
    const thrown = await refusal(async () => {
      response = (await testMeetingGuard(args, (() => loader(args)) as never)) as Response;
    });
    return thrown ?? response!;
  };
  assert.equal((await open()).status, 404);
  assert.equal((await open("reader")).status, 404);
  assert.equal((await open("admin")).status, 200);
  const digest = createHash("sha256").update(`test-meeting:${token}`).digest("hex");
  const linked = await open(undefined, `tm_${made.id}=${digest}`);
  assert.equal(linked.status, 200);
  assert.equal(linked.headers.get("Cache-Control"), "private, no-store");
});

test("no read of a meeting for its organizers carries its private link's token", async () => {
  const da = await data();
  const made = await da.testMeetings.create(admin);
  const chair = { userId: "c", grants: [{ role: "chair", editionId: made.id }] } as never;
  const reads = [
    await da.editions.getById(chair, made.id),
    await da.editions.get(made.slug),
    await da.editions.listForChair(chair),
    await da.editions.list(admin),
  ];
  assert.ok(made.testToken);
  for (const read of reads) assert.ok(!JSON.stringify(read).includes(made.testToken));
});

test("a test meeting keeps its season and year, and its address when it is renamed", async () => {
  const da = await data();
  const made = await da.testMeetings.create(admin);
  const { season, year } = made;
  await refused(
    da.editions.rename(admin, made.id, { name: "Real", season: "spring", year: 2028 }),
    /keeps its season and year/,
  );
  const renamed = await da.editions.rename(admin, made.id, { name: "Dry Run", season, year });
  assert.deepEqual([renamed.name, renamed.slug], ["Dry Run", made.slug]);
});

test("a meeting whose Registration Information page has revisions can move, and they move with it", async () => {
  const da = await data();
  await edition("ed-move", "fall-2051", "draft", null);
  const page = db.prepare(
    "INSERT INTO page (slug, source, title, html, render_version, created_at, updated_at) VALUES (?, 's', 't', 'h', '1', 1, 1)",
  );
  const revision = db.prepare(
    "INSERT INTO page_revision (id, page_slug, event, change_id, version, source, created_at) VALUES (?, ?, 'save', 'c', 'v', 's', 1)",
  );
  await db.batch([
    page.bind("registration-2051-fall"),
    revision.bind("rev-1", "registration-2051-fall"),
    page.bind("registration-2053-fall"),
  ]);
  const at = async () =>
    (await db.prepare("SELECT page_slug FROM page_revision WHERE id = 'rev-1'").first<{
      page_slug: string;
    }>())!.page_slug;
  await da.editions.rename(admin, "ed-move", { name: "Moved", season: "fall", year: 2052 });
  assert.equal(await at(), "registration-2052-fall");
  // An address another page holds is left to it, and the page stays with its revisions.
  await da.editions.rename(admin, "ed-move", { name: "Moved", season: "fall", year: 2053 });
  assert.equal(await at(), "registration-2052-fall");
});

test("a new meeting cannot start at a stage its settings would refuse", async () => {
  const da = await data();
  const input = { name: "New", season: "fall", year: 2061 } as const;
  await refused(da.editions.create(admin, { ...input, status: "submission_open" }), /topic/);
  await refused(da.editions.create(admin, { ...input, status: "scheduled" }), /starts/);
  const made = await da.editions.create(admin, input);
  assert.equal(made.status, "draft");
  // A scheduled meeting's start date is not cleared by a change that leaves the stage out.
  const starts = new Date(Date.UTC(2061, 9, 1));
  await da.editions.update(admin, made.id, { status: "scheduled", meetingStartsAt: starts });
  await refused(da.editions.update(admin, made.id, { meetingStartsAt: null }), /starts/);
});

test("an unlinked document belongs to the meeting on file for its season and year, at any stage", async () => {
  const da = await data();
  const { pastMeetings } = await import("../app/lib/meeting-archive.server");
  await edition("ed-ahead", "spring-2071", "registration_open", Date.UTC(2071, 2, 1));
  const doc = await da.documents.create(admin, {
    category: "program",
    title: "Spring 2071 Program",
    season: "spring",
    year: 2071,
    r2Key: "documents/spring-2071.pdf",
  });
  await da.documents.publish(admin, doc.id);
  const listed = (await pastMeetings(da)).map((m) => m.slug);
  assert.ok(!listed.includes("spring-2071"), "an upcoming meeting is not a past one");
  assert.equal((await pastMeetings(da, { slug: "spring-2071" })).length, 0);
  // Its meeting is still ahead, so the feed dates it by the day it was added.
  const [recent] = (await da.documents.listRecent(["program"], 50)).filter((d) => d.id === doc.id);
  assert.equal(recent?.publishedAt.getTime(), doc.createdAt.getTime());
});

test("every scheduled meeting the sitemap lists has a page", async () => {
  await edition("ed-next", "spring-2029", "scheduled", 1);
  await edition("ed-later", "fall-2029", "scheduled", Date.UTC(2029, 9, 1));
  const { loader } = await import("../app/routes/meetings.$slug");
  const load = (slug: string) =>
    loader({
      request: request(`/meetings/${slug}`),
      params: { slug },
      context: asRouteContext(),
    } as never);
  const next = await refusal(() => load("spring-2029"));
  assert.equal(next?.headers.get("Location"), "/registration");
  const later = (await load("fall-2029")) as { info: { meeting: { slug: string } } | null };
  assert.equal(later.info?.meeting.slug, "fall-2029");
  assert.equal((await refusal(() => load("fall-2999")))?.status, 404);
});

test("a generated document whose address another document holds says which one", async () => {
  const da = await data();
  await edition("ed-gen", "spring-2081", "draft", null);
  await da.documents.create(admin, { category: "program", title: "Spring 2081 Program" });
  await refused(
    da.documents.recordGenerating(admin, { editionId: "ed-gen", category: "program" }),
    /"Spring 2081 Program" already has the web address/,
  );
});

test("a blank slug is made from the title, for an existing document as for a new one", async () => {
  const da = await data();
  const doc = await da.documents.create(admin, { category: "other", title: "First Title" });
  const saved = await da.documents.update(admin, doc.id, { title: "Second Title", slug: "" });
  assert.equal(saved?.slug, "second-title");
});

test("a document moves only to a category that takes its file", async () => {
  const da = await data();
  const pdf = await da.documents.create(admin, { category: "other", title: "A PDF" });
  await refused(da.documents.update(admin, pdf.id, { category: "brand_image" }), /PNG/);
  const image = await da.documents.create(admin, {
    category: "brand_image",
    title: "A Logo",
    mimeType: "image/png",
  });
  await refused(da.documents.update(admin, image.id, { category: "program" }), /PDF/);
  assert.equal(
    (await da.documents.update(admin, pdf.id, { category: "program" }))?.category,
    "program",
  );
});

test("a draft document is in no public list until it is published", async () => {
  const da = await data();
  const doc = await da.documents.create(admin, {
    category: "newsletter",
    title: "Draft Issue",
    season: "fall",
    year: 1998,
    r2Key: "documents/draft-issue.pdf",
  });
  const listed = async () => [
    (await da.documents.listByCategory("newsletter")).some((d) => d.slug === doc.slug),
    (await da.documents.listRecent(["newsletter"], 50)).some((d) => d.id === doc.id),
  ];
  assert.deepEqual(await listed(), [false, false]);
  await da.documents.publish(admin, doc.id);
  assert.deepEqual(await listed(), [true, true]);
});

test("a newsletter is published only with its season and year", async () => {
  const da = await data();
  const doc = await da.documents.create(admin, { category: "newsletter", title: "No Issue" });
  await refused(da.documents.publish(admin, doc.id), /season and year/);
  // An upload cut off before its file was stored has a row and no file: publishing it would link to nothing.
  const cutOff = await da.documents.create(admin, { category: "other", title: "Cut Off" });
  await refused(da.documents.publish(admin, cutOff.id), /Upload the file again/);
  await da.documents.update(admin, doc.id, { r2Key: "documents/no-issue.pdf" });
  await refused(da.documents.update(admin, doc.id, { status: "published" }), /season and year/);
  const issue = { season: "fall", year: 1999 } as const;
  await da.documents.update(admin, doc.id, { status: "published", ...issue });
  await refused(da.documents.update(admin, doc.id, { year: null }), /season and year/);
});

test("an upload that could not be published is refused before anything is stored", async () => {
  const da = await data();
  const { documentAction } = await import("../app/lib/document-actions.server");
  const upload = async (fields: Record<string, string>) => {
    const form = new FormData();
    for (const [name, value] of Object.entries({ intent: "create", ...fields }))
      form.set(name, value);
    form.set("file", new File(["%PDF-1.7 x"], "x.pdf", { type: "application/pdf" }));
    const body = new Response(form);
    const init = {
      method: "POST",
      body: await body.arrayBuffer(),
      headers: { "Content-Type": body.headers.get("Content-Type")! },
    };
    return documentAction(
      request("/admin/documents/new", "admin", init),
      workerEnv as unknown as Env,
    );
  };
  const fields = { title: "Loose Issue", category: "newsletter", publish: "on", slug: "my-issue" };
  const failed = (await upload(fields)) as { error?: string };
  assert.match(JSON.stringify(failed), /season and year/);
  const stored = async () =>
    (await da.documents.listAll(admin)).filter((d) => d.title === "Loose Issue");
  assert.equal((await stored()).length, 0);
  assert.equal(
    ((await upload({ ...fields, season: "fall", year: "2001" })) as Response).status,
    302,
  );
  const [saved] = await stored();
  assert.deepEqual([saved?.status, saved?.slug], ["published", "my-issue"]);
});

test("an upload publishes only as asked before the file, and a failed last write leaves no file", async () => {
  const { documentAction } = await import("../app/lib/document-actions.server");
  const upload = async (title: string, after?: string) => {
    const form = new FormData();
    const fields = { intent: "create", category: "newsletter", season: "fall", year: "2002" };
    for (const [name, value] of Object.entries({ ...fields, title })) form.set(name, value);
    form.set("file", new File(["%PDF-1.7 x"], "x.pdf", { type: "application/pdf" }));
    if (after) form.set(after, "on");
    const body = new Response(form);
    const init = {
      method: "POST",
      body: await body.arrayBuffer(),
      headers: { "Content-Type": body.headers.get("Content-Type")! },
    };
    return documentAction(
      request("/admin/documents/new", "admin", init),
      workerEnv as unknown as Env,
    );
  };
  const counts = async () => [
    (await db.prepare("SELECT COUNT(*) AS n FROM document").first<{ n: number }>())?.n,
    (await (workerEnv.UPLOADS as R2Bucket).list()).objects.length,
  ];
  await upload("Sent as a draft", "publish");
  const row = await db
    .prepare("SELECT status FROM document WHERE title = 'Sent as a draft'")
    .first<{ status: string }>();
  assert.equal(row?.status, "draft");

  const before = await counts();
  await db
    .prepare(
      "CREATE TRIGGER no_key BEFORE UPDATE OF r2_key ON document BEGIN SELECT RAISE(ABORT, 'refused'); END",
    )
    .run();
  try {
    await assert.rejects(upload("Stray"));
  } finally {
    await db.prepare("DROP TRIGGER no_key").run();
  }
  assert.deepEqual(await counts(), before);
});
