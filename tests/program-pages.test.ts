import { test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import type { Actor } from "../app/lib/data-access";
import { programHead } from "../app/lib/site-meta";
import { withProgramCopies } from "../app/lib/program-copies";
import { meetingPages } from "../app/lib/meeting-pages";
import { openTestData } from "./d1";
import { pastMeetings } from "../app/lib/meeting-archive.server";

// A meeting's program page with no program is left out of the sitemap, llms.txt and the Markdown copies, asks not to be
// indexed and carries no Event; once it has a session it is all back.
const admin = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;

// A parsed JSON-LD node, read loosely.
// oxlint-disable-next-line typescript/no-explicit-any
type Ld = Record<string, any>;

test("a program page with no sessions is not listed for the sitemap and llms.txt until it has one", async () => {
  const { mf, da } = await openTestData();
  try {
    const built = await da.editions.create(admin, {
      name: "2031 Fall Meeting",
      season: "fall",
      year: 2031,
      status: "archived",
    });
    const bare = await da.editions.create(admin, {
      name: "2032 Fall Meeting",
      season: "fall",
      year: 2032,
      status: "archived",
    });
    await da.programSessions.create(admin, { editionId: built.id, title: "Opening" });
    const listed = async () => {
      const withProgram = await da.programSessions.listSlugsWithProgram();
      return (await da.editions.listPublic()).flatMap((m) =>
        meetingPages({ ...m, abstractCount: 3 }, withProgram).map((p) => p.path),
      );
    };
    let paths = await listed();
    assert.ok(paths.includes(`/meetings/${built.slug}/program`));
    assert.ok(!paths.includes(`/meetings/${bare.slug}/program`));
    assert.ok(paths.includes(`/meetings/${bare.slug}/abstracts`), "its abstracts are still listed");
    assert.ok(paths.includes(`/meetings/${bare.slug}`), "its own page is always listed");
    assert.ok(!paths.some((path) => path.startsWith("/people")), "no page for an individual");
    await da.programSessions.create(admin, { editionId: bare.id, title: "Opening" });
    paths = await listed();
    assert.ok(paths.includes(`/meetings/${bare.slug}/program`));
  } finally {
    await (mf as Miniflare).dispose();
  }
});

const edition = {
  name: "2026 Fall Meeting",
  meetingStartsAt: new Date("2026-10-15T05:00:00Z"),
  meetingEndsAt: new Date("2026-10-17T05:00:00Z"),
  venueName: "Hotel",
  city: "Houston, TX",
};
const text = (head: ReturnType<typeof programHead>) => JSON.stringify(head);

test("the head of a program page: Event and indexing only when there is a program", () => {
  const withProgram = text(programHead([], "/meetings/fall-2026/program", edition, true));
  assert.match(withProgram, /"@type":"Event"/);
  assert.doesNotMatch(withProgram, /noindex/);
  const without = text(programHead([], "/meetings/fall-2026/program", edition, false));
  assert.doesNotMatch(without, /"@type":"Event"/);
  assert.match(without, /noindex/);
});

test("a program page with no program has no Markdown copy, one with a program has", async () => {
  const seen: string[] = [];
  const copies = async (request: Request) => (
    seen.push("copies"),
    new Response(`copy ${new URL(request.url).pathname}`)
  );
  const plain = async (request: Request) => (
    seen.push("plain"),
    // The site's own answer: the stub page itself, and a 404 for a Markdown copy that does not exist.
    new Response("site", {
      status: /\.md |text\/markdown/.test(`${request.url} ${request.headers.get("Accept")}`)
        ? 404
        : 200,
    })
  );
  const gate = withProgramCopies(
    copies as never,
    plain as never,
    async (_env, slug) => slug === "built",
  );
  const get = (path: string, accept = "text/html") =>
    gate(
      new Request(`https://txasm.org${path}`, { headers: { Accept: accept } }),
      {} as Env,
      {} as ExecutionContext,
    );
  assert.equal((await get("/meetings/bare/program.md")).status, 404);
  assert.equal((await get("/meetings/bare/program", "text/markdown")).status, 404);
  assert.equal((await get("/meetings/built/program.md")).status, 200);
  assert.deepEqual(seen, ["plain", "plain", "copies"]);
  // The HTML of a bare program page is the site's own answer too, so it carries no Link to the missing copy.
  assert.equal((await get("/meetings/bare/program")).status, 200);
  assert.equal(seen.at(-1), "plain");
  // Every other page goes straight to the copies handler.
  assert.equal((await get("/meetings/bare/abstracts.md")).status, 200);
});

test("the Event on a program page: calendar days, a PostalAddress without a doubled state, an id", () => {
  const head = programHead([], "/meetings/fall-2026/program", edition, true);
  const ld = head
    .map((t) => (t as Ld)["script:ld+json"])
    .find((node) => node?.["@type"] === "Event");
  assert.equal(ld.startDate, "2026-10-15");
  assert.equal(ld.endDate, "2026-10-17");
  assert.equal(ld["@id"], "https://txasm.org/meetings/fall-2026/program#event");
  assert.equal(ld.eventStatus, "https://schema.org/EventScheduled");
  assert.deepEqual(ld.location.address, {
    "@context": "https://schema.org",
    "@type": "PostalAddress",
    addressLocality: "Houston",
    addressRegion: "TX",
    addressCountry: "US",
  });
  assert.doesNotMatch(JSON.stringify(ld.location), /Texas/);
});

// Publishing the program (Scheduled) keeps the meeting the next one, so registration and the menu keep it, and it does
// not move into Past Meetings until it is complete.
test("a scheduled meeting is still the next meeting, not a past one", async () => {
  const { mf, da } = await openTestData();
  try {
    const next = await da.editions.create(admin, {
      name: "2033 Spring Meeting",
      season: "spring",
      year: 2033,
    });
    await da.editions.update(admin, next.id, {
      status: "scheduled",
      meetingStartsAt: new Date(Date.UTC(2033, 2, 1)),
    });
    const done = await da.editions.create(admin, {
      name: "2032 Spring Meeting",
      season: "spring",
      year: 2032,
      status: "complete",
    });
    const upcoming = (await da.editions.listUpcoming()).map((m) => m.slug);
    const past = (await pastMeetings(da)).map((m) => m.slug);
    assert.ok(upcoming.includes(next.slug));
    assert.ok(!past.includes(next.slug));
    assert.ok(past.includes(done.slug));
    assert.ok(!upcoming.includes(done.slug));
  } finally {
    await (mf as Miniflare).dispose();
  }
});

test("a scheduled meeting's abstracts stay back until their own date, while its program is out", async () => {
  const { mf, da } = await openTestData();
  try {
    const next = await da.editions.create(admin, {
      name: "2034 Spring Meeting",
      season: "spring",
      year: 2034,
    });
    await da.editions.update(admin, next.id, {
      status: "scheduled",
      meetingStartsAt: new Date(Date.UTC(2034, 2, 1)),
    });
    const out = async () =>
      (await da.editions.listUpcoming()).find((m) => m.slug === next.slug)?.abstractsOut;
    const db = await (mf as Miniflare).getD1Database("DB");
    await db.batch([
      db.prepare(
        "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-s', 's@example.com', 1, 1)",
      ),
      db
        .prepare(
          "INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES ('ab-held', ?, 'u-s', 'Held', 'accepted', 1, 1)",
        )
        .bind(next.id),
    ]);
    // What the meeting pages, the sitemap and llms.txt link from: no count, so no link, until the date.
    const counted = async () =>
      (await da.editions.listPublic()).find((m) => m.slug === next.slug)?.abstractCount;
    assert.equal(await da.publicAbstracts.listForEdition(next.slug), null);
    assert.equal(await out(), false);
    assert.equal(await counted(), 0);

    await da.editions.update(admin, next.id, {
      abstractsPublicAt: new Date(Date.now() + 86_400_000),
    });
    assert.equal(await da.publicAbstracts.listForEdition(next.slug), null);
    assert.equal(await out(), false);

    await da.editions.update(admin, next.id, { abstractsPublicAt: new Date(Date.now() - 60_000) });
    assert.notEqual(await da.publicAbstracts.listForEdition(next.slug), null);
    assert.equal(await out(), true);
    assert.equal(await counted(), 1);
  } finally {
    await (mf as Miniflare).dispose();
  }
});

test("a meeting opens for abstracts only once it has a topic", async () => {
  const { mf, da } = await openTestData();
  try {
    const ed = await da.editions.create(admin, {
      name: "2035 Spring Meeting",
      season: "spring",
      year: 2035,
      status: "registration_open",
    });
    await assert.rejects(da.editions.update(admin, ed.id, { status: "submission_open" }), /topic/);
    await da.abstractCategories.create(admin, { editionId: ed.id, name: "Virology" });
    await da.editions.update(admin, ed.id, { status: "submission_open" });
    assert.equal((await da.editions.get(ed.slug)).status, "submission_open");
  } finally {
    await (mf as Miniflare).dispose();
  }
});

// A program or abstract book belongs to the meeting the admin picked on the Documents page, whatever its slug says; one
// linked to none belongs to the meeting of its season and year (COD-62). One meeting's page reads that meeting alone.
test("a meeting's documents are found by the meeting they are linked to, not by their slug", async () => {
  const { mf, da } = await openTestData();
  try {
    const spring = await da.editions.create(admin, {
      name: "2040 Spring Meeting",
      season: "spring",
      year: 2040,
      status: "complete",
    });
    const fall = await da.editions.create(admin, {
      name: "2040 Fall Meeting",
      season: "fall",
      year: 2040,
      status: "complete",
    });
    const db = await (mf as Miniflare).getD1Database("DB");
    const insert = db.prepare(
      "INSERT INTO document (id, category, status, source, title, year, season, edition_id, slug, created_at, updated_at) VALUES (?, ?, 'published', 'uploaded', ?, ?, ?, ?, ?, 1, 1)",
    );
    await db.batch([
      insert.bind("d1", "program", "Printed", null, null, spring.id, "spring-2040-printed-program"),
      // Named for the fall meeting, linked to the spring one.
      insert.bind(
        "d2",
        "abstract_book",
        "Book",
        2040,
        "fall",
        spring.id,
        "fall-2040-abstract-book",
      ),
      // Linked to no meeting: its season and year say whose it is.
      insert.bind("d3", "abstract_book", "Old", 1971, "spring", null, "spring-1971-abstract-book"),
    ]);
    const [springRow] = await pastMeetings(da, { slug: spring.slug });
    assert.equal(springRow?.program?.href, "/archive/programs/spring-2040-printed-program");
    assert.equal(springRow?.book?.href, "/archive/abstract-books/fall-2040-abstract-book");
    const only = await pastMeetings(da, { slug: fall.slug });
    assert.deepEqual(
      only.map((m) => [m.slug, m.program, m.book]),
      [[fall.slug, null, null]],
    );
    const old = (await pastMeetings(da)).find((m) => m.slug === "spring-1971");
    assert.equal(old?.book?.href, "/archive/abstract-books/spring-1971-abstract-book");
    // The list shows the host city alone, and none for a meeting known only from its documents.
    assert.equal(old?.city, "");
    assert.deepEqual(await pastMeetings(da, { slug: "no-such-meeting" }), []);
  } finally {
    await (mf as Miniflare).dispose();
  }
});
