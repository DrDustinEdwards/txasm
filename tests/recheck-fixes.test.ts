import { test } from "node:test";
import assert from "node:assert/strict";
import { withDeadlineYear } from "../app/lib/nominations";
import { meetingDay } from "../app/lib/format";
import { eventDate } from "../app/lib/site-meta";
import { DECISION_OUTCOME_ACTIONS, DECISION_OUTCOME_LABELS, reviewSummary } from "../app/lib/vocab";
import { resolveSettings } from "../app/lib/data-access/settings";

test("the nominations deadline leaves a longer day alone", () => {
  const now = new Date("2026-12-08T12:00:00Z");
  for (const text of ["Deadline: August 15", "Deadline: August 10", "Deadline: August 1st"]) {
    assert.equal(withDeadlineYear(`<p>${text}</p>`, now), `<p>${text}</p>`);
  }
});

test("the nominations deadline names the next August 1", () => {
  const html = "<p>Deadline: August 1</p><p>Deadline: August 1</p>";
  assert.equal(
    withDeadlineYear(html, new Date("2026-12-08T12:00:00Z")),
    "<p>Deadline: August 1, 2027</p><p>Deadline: August 1, 2027</p>",
  );
  assert.match(withDeadlineYear(html, new Date("2027-03-01T12:00:00Z")), /August 1, 2027/);
  // On the day itself it is still this year's; the day after it is next year's.
  assert.match(withDeadlineYear(html, new Date("2027-08-01T17:00:00Z")), /August 1, 2027/);
  assert.match(withDeadlineYear(html, new Date("2027-08-02T17:00:00Z")), /August 1, 2028/);
  assert.equal(
    withDeadlineYear("<p>Deadline: August 1, 2029</p>", new Date("2026-12-08T12:00:00Z")),
    "<p>Deadline: August 1, 2029</p>",
  );
});

const blank = {
  orgName: null,
  shortName: null,
  orgFullName: null,
  tagline: null,
  foundingYear: null,
  contactEmail: null,
  facebookUrl: null,
  footerLinks: null,
  defaultAbstractWordLimit: 250,
  profileRoles: null,
  timeZone: "America/Chicago",
  parentOrgName: "American Society for Microbiology",
  parentOrgUrl: "https://asm.org",
  stateName: "Texas",
  stateCode: "TX",
  activeMonths: 24,
  conductText: null,
  conductUrl: null,
  refundsEndAtEarlyDeadline: true,
  deletedRecordYears: 7,
  showArchiveCharts: true,
};

test("a footer Awards link saved as /awardees opens the awards index", () => {
  const links = (raw: string) => resolveSettings({ ...blank, footerLinks: raw }).footerLinks;
  assert.deepEqual(
    links('[{"label":"Awards","url":"/awardees"},{"label":"Contact","url":"/contact"}]'),
    [
      { label: "Awards", url: "/awards" },
      { label: "Contact", url: "/contact" },
    ],
  );
  // Only that label: a link someone named Awardees on purpose keeps its address.
  assert.deepEqual(links('[{"label":"Awardees","url":"/awardees"}]'), [
    { label: "Awardees", url: "/awardees" },
  ]);
});

test("a meeting's dates in structured data keep its last day", () => {
  // Typed as Central dates with no time: midnight CDT is 05:00 UTC, midnight CST 06:00 UTC.
  assert.equal(eventDate(new Date("2027-10-16T05:00:00.000Z")), "2027-10-16");
  assert.equal(eventDate(new Date("2027-01-16T06:00:00.000Z")), "2027-01-16");
  // A real time of day stays an instant, 7:00 PM in summer (midnight UTC) included, and its day is the Central one.
  const evening = new Date("2027-03-20T00:00:00.000Z");
  assert.equal(eventDate(evening), "2027-03-20T00:00:00.000Z");
  assert.equal(meetingDay(evening), "2027-03-19");
  assert.equal(eventDate(new Date("2027-10-14T14:00:00.000Z")), "2027-10-14T14:00:00.000Z");
  assert.equal(eventDate(null), undefined);
});

test("robots.txt lists each disallowed path once", async () => {
  const { ROBOTS_DISALLOW } = await import("../app/lib/site-meta");
  assert.equal(new Set(ROBOTS_DISALLOW).size, ROBOTS_DISALLOW.length);
});

test("the chair's review line uses the same words as the buttons and correct plurals", () => {
  assert.equal(reviewSummary(0, { accept: 0, revise: 0, reject: 0 }), "No reviews");
  assert.equal(
    reviewSummary(1, { accept: 0, revise: 1, reject: 0 }),
    "1 review: 1 asks for changes",
  );
  assert.equal(reviewSummary(1, { accept: 0, revise: 0, reject: 1 }), "1 review: 1 declines");
  assert.equal(
    reviewSummary(3, { accept: 2, revise: 0, reject: 1 }),
    "3 reviews: 2 accept, 1 declines",
  );
  assert.equal(DECISION_OUTCOME_ACTIONS.revise, "Ask for Changes");
  assert.equal(DECISION_OUTCOME_LABELS.revise, "Changes Requested");
});

test("versioned static files are cached for a year and the viewer's folder exists", async () => {
  const { readFileSync, existsSync } = await import("node:fs");
  const { PDFJS_PATH } = await import("../app/lib/pdfjs-path");
  const { execFileSync } = await import("node:child_process");
  execFileSync("npx", ["tsx", "scripts/write-headers.ts"]);
  const headers = readFileSync("public/_headers", "utf8");
  const rule = (path: string) =>
    new RegExp(`^${path.replace(/[*.]/g, "\\$&")}\\n  Cache-Control: (.*)$`, "m").exec(
      headers,
    )?.[1];
  assert.equal(rule("/pdfjs-*"), "public, max-age=31536000, immutable");
  assert.equal(rule("/pagedjs/*"), "public, max-age=31536000, immutable");
  // Names that stay the same when the file changes are asked for again after five minutes.
  assert.equal(rule("/fonts/*"), "public, max-age=300, must-revalidate");
  assert.equal(rule("/icon*"), "public, max-age=300, must-revalidate");
  // The folder is named for the version, so a file under it never changes: the worker and the script are there.
  assert.ok(existsSync(`public${PDFJS_PATH}pdf.min.mjs`));
  assert.ok(existsSync(`public${PDFJS_PATH}pdf.worker.min.mjs`));
});

test("llms-full.txt is cached for an hour and nothing else is touched", async () => {
  const { cacheLlmsFull } = await import("../app/lib/program-copies");
  const inner = async () => new Response("text", { headers: { "Cache-Control": "no-store" } });
  const wrapped = cacheLlmsFull(inner);
  const get = (path: string) =>
    wrapped(new Request(`https://x.test${path}`), {} as Env, {} as ExecutionContext);
  assert.equal((await get("/llms-full.txt")).headers.get("cache-control"), "public, max-age=3600");
  assert.equal((await get("/llms.txt")).headers.get("cache-control"), "no-store");
});

// The privacy page states the periods the nightly prune uses, from the same constants, and the zone label on the
// admin forms is read from the meeting zone, so neither can drift from what the code does.
test("the privacy page's periods and the zone label come from the constants", async () => {
  const { readFileSync } = await import("node:fs");
  const privacy = readFileSync("app/routes/privacy.tsx", "utf8");
  assert.match(privacy, /\{SENSITIVE_DAYS_AFTER_MEETING\} days/);
  assert.match(privacy, /\{CONTACT_MESSAGE_MONTHS\} months/);
  assert.doesNotMatch(privacy, /\b(90 days|12\s+months)\b/);
  const { MEETING_ZONE_NAME } = await import("../app/lib/format");
  assert.equal(MEETING_ZONE_NAME, "Central Time");
  const { sendEmail } = await import("../app/lib/email.server");
  // Mail is off here, so nothing is sent; the sender's name is the settings' short name, not the deploy variable.
  const sent: Array<{ from: { name: string } }> = [];
  const env = {
    EMAIL_ENABLED: "true",
    EMAIL_FROM: "no-reply@example.org",
    EMAIL_FROM_NAME: "Variable",
    SEND_EMAIL: { send: async (m: { from: { name: string } }) => void sent.push(m) },
  } as unknown as Env;
  await sendEmail(
    env,
    { to: "a@example.org", subject: "s", text: "t" },
    { names: { shortName: "Setting", orgName: "Org" } as never },
  );
  assert.equal(sent[0]?.from.name, "Setting");
});
