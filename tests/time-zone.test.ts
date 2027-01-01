import { test } from "node:test";
import assert from "node:assert/strict";
import { formatDate } from "capsomer/behavior/time";
import { toDateTimeLocal } from "capsomer/behavior/field";
import { parseDateTime, parseTimeOnDay } from "../app/lib/form.server";
import {
  centralDay,
  DATE_TIME,
  formatDeadline,
  MEETING_ZONE,
  MEETING_ZONE_NAME,
} from "../app/lib/format";
import { dateRange } from "../app/lib/meeting-display";
import { PARENT_ORGANIZATION } from "../app/lib/brand";
import type { Actor } from "../app/lib/data-access/core";
import { openTestData } from "./d1";
import { programDays, type ProgramSessionResolved } from "../app/lib/data-access/program-model";

// Meetings are in Texas: a typed time is Central wall-clock time, stored as the UTC instant, shown as Central.
const iso = (value: string) => parseDateTime(value)?.toISOString();

test("a typed Central time becomes the right UTC instant on either side of the daylight-saving changes", () => {
  assert.equal(MEETING_ZONE, "America/Chicago");
  // CST (UTC-6) in winter, CDT (UTC-5) in summer.
  assert.equal(iso("2026-01-15T11:59"), "2026-01-15T17:59:00.000Z");
  assert.equal(iso("2026-07-15T11:59"), "2026-07-15T16:59:00.000Z");
  // Spring forward: Sunday 8 March 2026, 2:00 AM becomes 3:00 AM.
  assert.equal(iso("2026-03-07T23:59"), "2026-03-08T05:59:00.000Z");
  assert.equal(iso("2026-03-08T03:30"), "2026-03-08T08:30:00.000Z");
  assert.equal(iso("2026-03-08T12:00"), "2026-03-08T17:00:00.000Z");
  // Fall back: Sunday 1 November 2026, 2:00 AM becomes 1:00 AM.
  assert.equal(iso("2026-10-31T23:59"), "2026-11-01T04:59:00.000Z");
  assert.equal(iso("2026-11-01T12:00"), "2026-11-01T18:00:00.000Z");
  assert.equal(iso("2026-11-03T23:59"), "2026-11-04T05:59:00.000Z");
  assert.equal(parseDateTime(""), null);
});

test("what is stored shows back as the same wall-clock time, and the zone is named", () => {
  for (const typed of [
    "2026-03-08T03:30",
    "2026-07-04T08:30",
    "2026-11-03T23:59",
    "2027-02-01T00:00",
  ]) {
    assert.equal(toDateTimeLocal(parseDateTime(typed), MEETING_ZONE), typed);
  }
  const deadline = parseDateTime("2026-11-03T23:59");
  assert.equal(formatDate(deadline, DATE_TIME), "Nov 3, 2026, 11:59 PM CST");
  assert.equal(
    formatDate(parseDateTime("2026-07-03T23:59"), DATE_TIME),
    "Jul 3, 2026, 11:59 PM CDT",
  );
  assert.equal(centralDay(deadline!), "2026-11-03");
});

test("the program groups an evening event on the day it happens in Texas", () => {
  const session = (id: string, startsAt: Date) =>
    ({
      id,
      title: id,
      sessionDate: null,
      startsAt,
      endsAt: null,
      location: null,
      sortOrder: 0,
      items: [],
    }) as unknown as ProgramSessionResolved;
  const days = programDays([
    session("dinner", parseDateTime("2026-11-04T19:30")!),
    session("morning", parseDateTime("2026-11-05T08:30")!),
  ]);
  assert.deepEqual(
    days.map((d) => d.key),
    ["2026-11-04", "2026-11-05"],
  );
});

test("a time in the hour daylight saving skips is refused in plain words, not moved an hour", () => {
  for (const typed of ["2027-03-14T02:30", "2027-03-14T02:00", "2026-03-08T02:59"]) {
    assert.throws(
      () => parseDateTime(typed),
      (error: Error) => /does not exist in Central Time/.test(error.message),
      typed,
    );
  }
  assert.throws(() => parseTimeOnDay("2027-03-14", "02:30"), /does not exist in Central Time/);
  // The minutes either side of the skipped hour, and the repeated hour in November, are real times.
  assert.equal(iso("2027-03-14T01:59"), "2027-03-14T07:59:00.000Z");
  assert.equal(iso("2027-03-14T03:00"), "2027-03-14T08:00:00.000Z");
  assert.ok(parseDateTime("2026-11-01T01:30"));
  assert.throws(() => parseDateTime("not a time"), /valid date and time/);
});

// Last, as it moves the zone for the whole process.
test("the saved settings' zone is the one times are typed and shown in", async () => {
  const { mf, da } = await openTestData();
  const admin = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
  try {
    await assert.rejects(da.settings.update(admin, { timeZone: "CST" }));
    await da.settings.update(admin, { timeZone: "America/Denver", parentOrgName: "A Society" });
    assert.equal(MEETING_ZONE, "America/Denver");
    assert.equal(MEETING_ZONE_NAME, "Mountain Time");
    assert.equal(PARENT_ORGANIZATION, "A Society");
    assert.equal(iso("2027-03-01T23:59"), "2027-03-02T06:59:00.000Z");
    const late = new Date("2027-03-02T06:59:00.000Z");
    assert.equal(formatDeadline(late), "March 1, 2027, 11:59 PM MST");
    assert.equal(formatDate(late, DATE_TIME), "Mar 1, 2027, 11:59 PM MST");
    assert.equal(dateRange(late, null), "March 1, 2027");
    // Empty goes back to the default.
    assert.equal((await da.settings.update(admin, { timeZone: "" })).timeZone, "America/Chicago");
  } finally {
    await mf.dispose();
  }
});

test("a zone Intl does not know keeps the one in force", async () => {
  const format = await import("../app/lib/format");
  const before = format.MEETING_ZONE;
  format.setMeetingZone("time_zone");
  assert.equal(format.MEETING_ZONE, before);
});
