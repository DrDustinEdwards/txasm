import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import type { Actor } from "../app/lib/data-access";
import { abstractEvent, calendarFile } from "../app/lib/calendar";
import { publicWaits } from "../app/lib/data-access/program-model";
import { slotWhen } from "../app/lib/meeting-display";
import { emailPresenterTimes } from "../app/lib/outreach.server";
import { presenterTimesEmail } from "../app/lib/email.server";
import { openTestData } from "./d1";

// A presenter's slot on the published program: hidden until the program is public, shown as Central day, time and room,
// offered as an .ics file, and mailed to each presenter once.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
const env = { BETTER_AUTH_URL: "https://example.org" } as unknown as Env;
const chair = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed-t" }] } as Actor;
const edition = { id: "ed-t", name: "Sample meeting", slug: "fall-2026" };

// Friday, October 16, 2026: 2:00 to 3:30 PM CDT is 19:00 to 20:30 UTC.
// The day as the program form stores it: the typed date's UTC midnight.
const DAY = Date.parse("2026-10-16");
const START = Date.parse("2026-10-16T19:00:00Z");
const END = Date.parse("2026-10-16T20:30:00Z");
const TALK = Date.parse("2026-10-16T19:15:00Z");

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, name, created_at, updated_at) VALUES ('u-s', 'submitter@example.com', 'Sam Submitter', 1, 1), ('u-chair', 'chair@example.com', 'Chair', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-t', 'fall-2026', 'Sample meeting', 'fall', 2026, 'decisions', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, code, created_at, updated_at) VALUES ('t1', 'ed-t', 'u-s', 'Poster <i>one</i>', 'accepted', 'P1', 1, 1), ('t2', 'ed-t', 'u-s', 'Talk two', 'accepted', 'T2', 1, 1), ('t3', 'ed-t', 'u-s', 'Not placed', 'accepted', 'P3', 1, 1), ('t4', 'ed-t', 'u-s', 'Withdrawn', 'withdrawn', NULL, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO author (id, abstract_id, first_name, last_name, email, ordinal, is_presenting, created_at) VALUES ('ta1', 't1', 'Bea', 'Bell', 'bea@example.com', 1, 1, 1), ('ta2', 't2', 'Bea', 'Bell', 'bea@example.com', 1, 1, 1), ('ta3', 't3', 'Cal', 'Cole', 'cal@example.com', 1, 1, 1)",
    ),
    db
      .prepare(
        "INSERT INTO program_session (id, edition_id, title, session_date, starts_at, ends_at, location, sort_order, created_at, updated_at) VALUES ('s1', 'ed-t', 'Poster Session A', ?, ?, ?, 'Exhibit Hall', 1, 1, 1)",
      )
      .bind(DAY, START, END),
    db
      .prepare(
        "INSERT INTO program_item (id, session_id, abstract_id, kind, starts_at, sort_order, created_at, updated_at) VALUES ('i1', 's1', 't1', 'poster', NULL, 1, 1, 1), ('i2', 's1', 't2', 'talk', ?, 2, 1, 1), ('i4', 's1', 't4', 'poster', NULL, 3, 1, 1)",
      )
      .bind(TALK),
  ]);
});
after(() => mf.dispose());

test("no slot shows before the program is public", async () => {
  assert.equal((await da.program.slotsFor(["t1", "t2"])).size, 0);
});

test("a published program gives each placed, accepted abstract its day, time and room", async () => {
  await db.prepare("UPDATE edition SET status = 'scheduled' WHERE id = 'ed-t'").run();
  const slots = await da.program.slotsFor(["t1", "t2", "t3", "t4"]);
  assert.deepEqual([...slots.keys()].sort(), ["t1", "t2"], "not the unplaced or the withdrawn one");
  const poster = slots.get("t1")!;
  assert.equal(poster.sessionTitle, "Poster Session A");
  assert.equal(poster.location, "Exhibit Hall");
  assert.equal(poster.ownTime, false);
  assert.equal(slotWhen(poster), "Friday, October 16, 2:00 PM–3:30 PM CDT");
  const talk = slots.get("t2")!;
  assert.equal(talk.ownTime, true);
  assert.equal(slotWhen(talk), "Friday, October 16, 2:15 PM CDT", "a talk's own start, no end");
  assert.equal(slotWhen({ ...poster, startsAt: null, endsAt: null }), "Friday, October 16");
  const allDay = abstractEvent({
    abstractId: "t1",
    title: "Poster",
    slot: { ...poster, startsAt: null, endsAt: null },
    meeting: { name: "Sample meeting", venueName: null, city: null },
    origin: "https://txasm.org",
  });
  assert.match(
    calendarFile(allDay)!,
    /DTSTART;VALUE=DATE:20261016\r\nDTEND;VALUE=DATE:20261017\r\n/,
  );
});

test("the calendar file is a valid event in UTC with the room and the venue", async () => {
  const slot = (await da.program.slotsFor(["t1"])).get("t1")!;
  const event = abstractEvent({
    abstractId: "t1",
    title: "Poster <i>one</i>",
    slot,
    meeting: { name: "Sample meeting", venueName: "Hotel", city: "Houston, TX" },
    origin: "https://txasm.org",
  });
  const file = calendarFile(event, new Date("2026-09-01T00:00:00Z"))!;
  assert.ok(file.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"));
  assert.ok(file.endsWith("END:VCALENDAR\r\n"));
  assert.match(file, /\r\nDTSTART:20261016T190000Z\r\n/);
  assert.match(file, /\r\nDTEND:20261016T203000Z\r\n/);
  assert.match(file, /\r\nSUMMARY:Poster one\r\n/);
  assert.match(file, /\r\nLOCATION:Exhibit Hall\\, Hotel\\, Houston\\, TX\r\n/);
  assert.match(file, /\r\nUID:abstract-t1@txasm\.org\r\n/);
  for (const line of file.split("\r\n")) {
    assert.ok(new TextEncoder().encode(line).length <= 75, `folded: ${line}`);
  }
  const allDay = calendarFile({ ...event, startsAt: null, endsAt: null })!;
  assert.match(allDay, /DTSTART;VALUE=DATE:20261016\r\nDTEND;VALUE=DATE:20261017/);
  assert.equal(calendarFile({ ...event, startsAt: null, endsAt: null, day: null }), null);
});

test("emailing presenters their times sends one mail per person, once", async () => {
  const first = await emailPresenterTimes(env, da, chair, edition, null);
  assert.match(first.summary, /1 not sent/);
  const log = await da.emailLog.list(chair, "ed-t", { kinds: ["presenter_times"] });
  assert.deepEqual(
    log.map((r) => [r.toEmail, r.subject]),
    [["bea@example.com", "Your presentation time at Sample meeting"]],
    "Bea once for both abstracts; Cal's abstract is not on the program",
  );
});

test("a second click skips anyone mailed in the last 12 hours, and one click mails at most forty", async () => {
  const sent: Array<{ to: string }> = [];
  const on = {
    ...env,
    DB: db,
    EMAIL_ENABLED: "true",
    EMAIL_FROM: "no-reply@example.org",
    SEND_EMAIL: { send: async (m: { to: string }) => void sent.push(m) },
  } as unknown as Env;
  // 41 more presenters, each with a poster on the program.
  const extra = Array.from({ length: 41 }, (_, n) => n + 10);
  await db.batch(
    extra.flatMap((n) => [
      db.prepare(
        `INSERT INTO abstract (id, edition_id, submitter_id, title, status, code, created_at, updated_at) VALUES ('x${n}', 'ed-t', 'u-s', 'Poster ${n}', 'accepted', 'X${n}', 1, 1)`,
      ),
      db.prepare(
        `INSERT INTO author (id, abstract_id, first_name, last_name, email, ordinal, is_presenting, created_at) VALUES ('xa${n}', 'x${n}', 'P', 'N${n}', 'p${n}@example.com', 1, 1, 1)`,
      ),
      db.prepare(
        `INSERT INTO program_item (id, session_id, abstract_id, kind, starts_at, sort_order, created_at, updated_at) VALUES ('xi${n}', 's1', 'x${n}', 'poster', NULL, ${n}, 1, 1)`,
      ),
    ]),
  );
  // Bea was mailed an hour ago (and the try above, with mail off, is cleared).
  await db.prepare("DELETE FROM sent_email WHERE kind = 'presenter_times'").run();
  await db
    .prepare(
      "INSERT INTO sent_email (id, edition_id, kind, to_email, subject, outcome, created_at) VALUES ('se-bea', 'ed-t', 'presenter_times', 'bea@example.com', 's', 'sent', ?)",
    )
    .bind(Date.now() - 60 * 60 * 1000)
    .run();
  const first = await emailPresenterTimes(on, da, chair, edition, null);
  assert.equal(sent.length, 40, "forty a click");
  assert.ok(!sent.some((m) => m.to === "bea@example.com"), "Bea is not mailed again");
  assert.match(first.summary, /1 more are left/);
  await emailPresenterTimes(on, da, chair, edition, null);
  assert.equal(sent.length, 41, "the second click mails only the one left");
});

test("the mail lists each abstract's time and room, with the note first and one link", () => {
  const item = (title: string, n: number) => ({
    title,
    when: "Friday, October 16, 2:00 PM–3:30 PM CDT",
    where: "Poster Session A, Exhibit Hall",
    url: `https://txasm.org/meetings/fall-2026/abstracts/t${n}`,
  });
  const one = presenterTimesEmail({
    meetingName: "Sample meeting",
    note: "Bring your poster by 1 PM.",
    items: [item("Poster <i>one</i>", 1)],
    programUrl: "https://txasm.org/meetings/fall-2026/program",
  });
  assert.equal(one.subject, "Your presentation time at Sample meeting");
  const lines = one.text.split("\n\n");
  assert.equal(lines[0], "Bring your poster by 1 PM.");
  assert.ok(
    lines.includes(
      "Poster one: Friday, October 16, 2:00 PM–3:30 PM CDT, Poster Session A, Exhibit Hall.",
    ),
    one.text,
  );
  assert.equal(
    lines.at(-1),
    "Open Your Abstract: https://txasm.org/meetings/fall-2026/abstracts/t1",
  );

  const two = presenterTimesEmail({
    meetingName: "Sample meeting",
    note: null,
    items: [item("Poster one", 1), item("Talk two", 2)],
    programUrl: "https://txasm.org/meetings/fall-2026/program",
  });
  assert.ok(two.text.startsWith("The program for Sample meeting is out."), "no empty note line");
  assert.match(
    two.text,
    /Talk two: .*Exhibit Hall\. https:\/\/txasm\.org\/meetings\/fall-2026\/abstracts\/t2/,
  );
  assert.ok(two.text.endsWith("Open the Program: https://txasm.org/meetings/fall-2026/program"));
});

test("a chair is told what still hides the program or the abstracts, and nothing once both are public", () => {
  const now = new Date("2026-09-01T00:00:00Z");
  const waits = (status: "decisions" | "scheduled" | "complete", at: string | null = null) =>
    publicWaits({ status, abstractsPublicAt: at ? new Date(at) : null }, now);
  assert.match(waits("decisions")!, /an admin to move the meeting from Decisions to Scheduled/);
  assert.match(waits("scheduled")!, /admin sets the Abstracts Public date/);
  assert.match(waits("scheduled", "2026-10-01T05:00:00Z")!, /become public on October 1, 2026/);
  assert.equal(waits("scheduled", "2026-08-01T05:00:00Z"), null);
  assert.equal(waits("complete"), null);
});
