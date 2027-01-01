import { test } from "node:test";
import assert from "node:assert/strict";
import { calendarFile, meetingEvents } from "../app/lib/calendar";
import {
  asRouteContext,
  db,
  refusal,
  request,
  setUpRouteHarness,
  workerEnv,
} from "./route-harness";

// The meeting's Add to Calendar file: the meeting over its days and each date still ahead, for the meetings the public
// may see.
setUpRouteHarness();

const meeting = {
  slug: "spring-2027",
  name: "2027 Spring Meeting",
  venueName: "Mt. Lebanon Camps",
  venueAddress: "1701 Road; Suite 2",
  city: "Cedar Hill, TX",
  // April 1 to April 3, Central: the end is late on the 3rd, already the 4th in UTC.
  meetingStartsAt: new Date("2027-04-01T14:00:00Z"),
  meetingEndsAt: new Date("2027-04-04T04:00:00Z"),
  submissionDeadline: new Date("2027-03-02T05:59:00Z"),
  registrationClosesAt: new Date("2027-03-16T04:59:00Z"),
  fees: [
    { early: "$40.00", earlyUntil: new Date("2027-02-16T05:59:00Z") },
    { early: "$90.00", earlyUntil: new Date("2027-02-16T05:59:00Z") },
    // The same price early and late: the page shows no early date, so the file has none.
    { early: null, earlyUntil: new Date("2027-02-01T05:59:00Z") },
  ],
};
const build = (patch: Partial<typeof meeting> = {}, now = new Date("2027-01-01T00:00:00Z")) =>
  calendarFile(
    meetingEvents({
      editionId: "ed-1",
      meeting: { ...meeting, ...patch },
      origin: "https://txasm.org",
      now,
    }),
    now,
  );
const unfold = (file: string) => file.replace(/\r\n /g, "");

test("a meeting is one all-day event over its days, then each date ahead at its moment", () => {
  const file = build()!;
  const text = unfold(file);
  assert.match(text, /DTSTART;VALUE=DATE:20270401\r\nDTEND;VALUE=DATE:20270404\r\n/);
  assert.ok(
    text.includes("\r\nLOCATION:Mt. Lebanon Camps\\, 1701 Road\\; Suite 2\\, Cedar Hill\\, TX\r\n"),
  );
  assert.deepEqual(
    [
      ...text.matchAll(/UID:(.+)\r\n.+\r\nDTSTART[^:]*:(.+)\r\n(?:DTEND.+\r\n)?SUMMARY:(.+)\r\n/g),
    ].map((m) => [m[1], m[2], m[3]]),
    [
      ["meeting-ed-1@txasm.org", "20270401", "2027 Spring Meeting"],
      [
        "meeting-ed-1-abstracts-due@txasm.org",
        "20270302T055900Z",
        "Abstract Submission Deadline: 2027 Spring Meeting",
      ],
      [
        "meeting-ed-1-early-1@txasm.org",
        "20270216T055900Z",
        "Early Registration Ends: 2027 Spring Meeting",
      ],
      [
        "meeting-ed-1-registration-closes@txasm.org",
        "20270316T045900Z",
        "Registration Closes: 2027 Spring Meeting",
      ],
    ],
  );
  assert.ok(file.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:"));
  assert.ok(file.endsWith("END:VEVENT\r\nEND:VCALENDAR\r\n"));
  // A published METHOD would need an ORGANIZER (RFC 5546 3.2.1).
  assert.doesNotMatch(file, /METHOD:/);
  assert.equal(text.match(/\r\nDTSTAMP:20270101T000000Z\r\n/g)?.length, 4);
  for (const line of file.split("\r\n")) {
    assert.ok(new TextEncoder().encode(line).length <= 75, `folded: ${line}`);
    assert.doesNotMatch(line, /\n|\r/);
  }
});

test("a date that is unset or passed is left out, and no start date means no file", () => {
  const bare = build({ submissionDeadline: null as never, fees: [] })!;
  assert.equal(bare.match(/BEGIN:VEVENT/g)?.length, 2, "the meeting and the registration close");
  // A deadline holds through its own minute (format.ts deadlinePassed).
  const during = build({}, new Date("2027-03-16T04:59:30Z"))!;
  assert.equal(during.match(/BEGIN:VEVENT/g)?.length, 2);
  const after = build({}, new Date("2027-03-16T05:00:00Z"))!;
  assert.equal(after.match(/BEGIN:VEVENT/g)?.length, 1);
  // A one-day meeting ends the next day.
  assert.match(build({ meetingEndsAt: null as never })!, /DTEND;VALUE=DATE:20270402\r\n/);
  assert.equal(build({ meetingStartsAt: null as never }), null);
});

test("text escapes a newline of any kind, drops other controls, and folds between characters", () => {
  const file = build({ name: `a\r\nb\rc\nd\\e\u0007f ${"é".repeat(80)}` })!;
  assert.ok(unfold(file).includes(`SUMMARY:a\\nb\\nc\\nd\\\\ef ${"é".repeat(80)}\r\n`));
  for (const line of file.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75);
});

const ics = async (slug: string) => {
  const { loader } = await import("../app/routes/meetings.$slug.calendar");
  return loader({
    request: request(`/meetings/${slug}/calendar.ics`),
    params: { slug },
    context: asRouteContext(),
  } as never);
};

test("the route serves a public meeting's file, coming or past, and nothing else's", async () => {
  const at = (iso: string) => Date.parse(iso);
  await db.batch(
    [
      ["ed-next", "fall-2099", "fall", 2099, "registration_open", at("2099-10-01T15:00:00Z")],
      ["ed-held", "fall-2020", "fall", 2020, "complete", at("2020-10-01T15:00:00Z")],
      ["ed-draft", "fall-2098", "fall", 2098, "draft", at("2098-10-01T15:00:00Z")],
      ["ed-undated", "fall-2097", "fall", 2097, "registration_open", null],
    ].map(([id, slug, season, year, status, starts]) =>
      db
        .prepare(
          "INSERT INTO edition (id, slug, name, season, year, status, meeting_starts_at, created_at, updated_at) VALUES (?, ?, 'M', ?, ?, ?, ?, 1, 1)",
        )
        .bind(id, slug, season, year, status, starts),
    ),
  );

  const next = (await ics("fall-2099")) as Response;
  assert.equal(next.headers.get("Content-Type"), "text/calendar; charset=utf-8");
  assert.equal(next.headers.get("Content-Disposition"), 'attachment; filename="fall-2099.ics"');
  assert.match(await next.text(), /DTSTART;VALUE=DATE:20991001\r\n/);
  const held = (await ics("fall-2020")) as Response;
  assert.equal((await held.text()).match(/BEGIN:VEVENT/g)?.length, 1);

  for (const slug of ["fall-2098", "fall-2097", "fall-1901"]) {
    assert.equal((await refusal(() => ics(slug)))?.status, 404, slug);
  }

  // The Registration Information offers it until the meeting is over.
  const { getDataAccess } = await import("../app/lib/data-access");
  const { registrationInfo } = await import("../app/lib/registration-info.server");
  const da = getDataAccess(workerEnv as unknown as Env);
  const href = async (slug: string) =>
    (await registrationInfo(da, workerEnv as unknown as Env, await da.editions.get(slug), null))
      .meeting.calendarHref;
  assert.equal(await href("fall-2099"), "/meetings/fall-2099/calendar.ics");
  assert.equal(await href("fall-2020"), null);
  assert.equal(await href("fall-2097"), null);
});
