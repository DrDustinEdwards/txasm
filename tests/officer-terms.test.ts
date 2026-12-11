import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import type { Actor } from "../app/lib/data-access";
import { ValidationError } from "../app/lib/data-access/core";
import { termLabel } from "../app/lib/data-access/officers";
import { openTestData } from "./d1";

// A president's term runs June to June, so a two-year term spans three calendar years: it is stored as a start
// year and an end year (migration 0046) and shown as "2024–2026"; a row with no start year keeps the old page's text.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;

before(async () => {
  ({ mf, da } = await openTestData());
});

after(() => mf.dispose());

const past = (extra: Record<string, unknown>) => ({
  section: "past" as const,
  role: "Sample office",
  name: "Someone",
  ...extra,
});
const entries = async () =>
  (await da.branchOfficers.getPage()).pastTabs.find((t) => t.label === "Sample office")!.entries;

test("a term with years shows as start-end, one without keeps the old text", async () => {
  await da.branchOfficers.create(
    admin,
    past({ termStart: 2024, termEnd: 2026, term: "2024-2025" }),
  );
  await da.branchOfficers.create(admin, past({ name: "Older", term: "1976" }));
  await da.branchOfficers.create(admin, past({ name: "Brief", termStart: 1965, termEnd: 1965 }));
  const terms = (await entries()).map((e) => e.term);
  assert.deepEqual(terms.sort(), ["1965", "1976", "2024–2026"]);
});

test("a term's years are in order, from 1941, and an end year needs a start year", async () => {
  for (const bad of [
    { termEnd: 2026 },
    { termStart: 2026, termEnd: 2024 },
    { termStart: 1900, termEnd: 1902 },
    { termStart: 2024.5, termEnd: 2026 },
  ]) {
    await assert.rejects(da.branchOfficers.create(admin, past(bad)), ValidationError);
  }
});

test("a term can have a start year and no end year", async () => {
  await da.branchOfficers.create(admin, past({ name: "Open past", termStart: 2019 }));
  await da.branchOfficers.create(admin, {
    section: "officer",
    role: "Archivist",
    name: "Open now",
    termStart: 2023,
  });
  await da.branchOfficers.create(admin, {
    section: "officer",
    role: "President",
    name: "Open president",
    termStart: 2027,
  });
  await assert.rejects(
    da.branchOfficers.create(admin, {
      section: "officer",
      role: "President",
      name: "Even year",
      termStart: 2026,
    }),
    ValidationError,
  );
  assert.equal(
    termLabel({ term: null, termStart: 2019, termEnd: null, section: "past" }),
    "From 2019",
  );
  assert.equal(
    termLabel({ term: null, termStart: 2023, termEnd: null, section: "officer" }),
    "Since 2023",
  );
  assert.equal(termLabel({ term: null, termStart: 1965, termEnd: 1965, section: "past" }), "1965");
});

test("an officer's email must be an address, or empty", async () => {
  for (const email of ["not an email", "a@b", "mailto:x@y.org"]) {
    await assert.rejects(da.branchOfficers.create(admin, past({ email })), ValidationError, email);
  }
  await da.branchOfficers.create(admin, past({ name: "Mailable", email: "chair@example.org" }));
  await da.branchOfficers.create(admin, past({ name: "No mail", email: "  " }));
});

test("a current president serves two years from July 1 of an odd year", async () => {
  const president = (termStart: number, termEnd: number) => ({
    section: "officer" as const,
    role: "President",
    name: "Someone",
    termStart,
    termEnd,
  });
  for (const [s, e] of [
    [2024, 2026],
    [2025, 2026],
    [2025, 2028],
  ]) {
    await assert.rejects(da.branchOfficers.create(admin, president(s, e)), ValidationError);
  }
  await da.branchOfficers.create(admin, president(2025, 2027));
});
