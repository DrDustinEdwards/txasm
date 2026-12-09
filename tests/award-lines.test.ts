import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseEntryLine, recipientKey, storedRecipientKey } from "../scripts/award-lines";

// The awards importer's line reader: the mentor keyword starts a word, so a name that holds "pi" is not cut there.
test("a name with pi inside it is not split into a name and a mentor", () => {
  const cases: Array<[string, string, string | null, string | null]> = [
    [
      "1st Place - Luke Pickerill, University of Texas at Austin, Mentor: Gerald Palmer",
      "Luke Pickerill",
      "University of Texas at Austin",
      "Gerald Palmer",
    ],
    [
      "1st Brittany Shapiro, Texas A&M University Health Science Center, Mentor: Jon Skare",
      "Brittany Shapiro",
      "Texas A&M University Health Science Center",
      "Jon Skare",
    ],
    [
      "2nd Sara Ping, University of Texas at Dallas, Mentor: Kelli Palmer",
      "Sara Ping",
      "University of Texas at Dallas",
      "Kelli Palmer",
    ],
    [
      "1st John Pinard, Sam Houston State University, Mentor: Todd Primm",
      "John Pinard",
      "Sam Houston State University",
      "Todd Primm",
    ],
    ["Maria Tapia, Texas State University", "Maria Tapia", "Texas State University", null],
    [
      "Ana Lopez (Rice University) (Mentor: Pia Rossi)",
      "Ana Lopez",
      "Rice University",
      "Pia Rossi",
    ],
    [
      "Ravi Gupta, Baylor University, Advisor: Dana Pike",
      "Ravi Gupta",
      "Baylor University",
      "Dana Pike",
    ],
    ["Li Wei, UT Austin, PI: Hope Nguyen", "Li Wei", "UT Austin", "Hope Nguyen"],
    ["Pat Piper, Rice University", "Pat Piper", "Rice University", null],
  ];
  for (const [line, name, institution, mentor] of cases) {
    const parsed = parseEntryLine(line);
    assert.deepEqual(
      [parsed?.personName, parsed?.institution, parsed?.mentor],
      [name, institution, mentor],
      line,
    );
  }
});

test("no recipient in the seed data has a mentor that starts mid-word", () => {
  const data = JSON.parse(
    readFileSync(new URL("../scripts/seed-data/awards.json", import.meta.url), "utf8"),
  ) as {
    awards: Array<{ recipients?: Array<{ personName: string; mentor?: string | null }> }>;
  };
  const bad = data.awards.flatMap((a) =>
    (a.recipients ?? []).filter((r) => r.mentor && /^[a-z]/.test(r.mentor)),
  );
  assert.deepEqual(bad, []);
});

// Seeding again after the pattern fix must not add four correct recipients beside the four corrupt live rows.
test("the seed counts a row that still holds a known corrupt value as the corrected recipient, and no other", () => {
  const stored = (personName: string, mentor: string | null, year = "2023") => ({
    year,
    category: "Graduate",
    placement: "1st",
    personName,
    mentor,
  });
  const fileKey = recipientKey("2023", "Graduate", "1st", "Brittany Shapiro");
  const corrupt = stored(
    "Brittany Sha",
    "ro, Texas A&M University Health Science Center, Mentor: Jon Skare",
  );
  assert.equal(storedRecipientKey("o-b-williams-award", corrupt), fileKey);
  // Already corrected by hand: same key. Another award, another year or a changed mentor: left as it is.
  assert.equal(
    storedRecipientKey("o-b-williams-award", stored("Brittany Shapiro", "Jon Skare")),
    fileKey,
  );
  assert.notEqual(storedRecipientKey("joan-abramowitz-award", corrupt), fileKey);
  assert.notEqual(storedRecipientKey("o-b-williams-award", { ...corrupt, year: "2022" }), fileKey);
  assert.notEqual(
    storedRecipientKey("o-b-williams-award", { ...corrupt, mentor: "Jon Skare" }),
    fileKey,
  );
  // All four of the file's corrected recipients are matched by their corrupt rows.
  const awards = JSON.parse(readFileSync("scripts/seed-data/awards.json", "utf8")).awards as Array<{
    slug: string;
    recipients: Array<{ year: string; category?: string; placement?: string; personName: string }>;
  }>;
  const fixed: Array<[string, string, string, string, string]> = [
    [
      "sarah-a-mcintire-award",
      "2016",
      "Luke",
      "ckerill, University of Texas at Austin, Mentor: Gerald Palmer",
      "Luke Pickerill",
    ],
    [
      "o-b-williams-award",
      "2023",
      "Brittany Sha",
      "ro, Texas A&M University Health Science Center, Mentor: Jon Skare",
      "Brittany Shapiro",
    ],
    [
      "joan-abramowitz-award",
      "2016",
      "Sara",
      "ng, University of Texas at Dallas, Mentor: Kelli Palmer",
      "Sara Ping",
    ],
    [
      "joan-abramowitz-award",
      "2014",
      "John",
      "nard, Sam Houston State University, Mentor: Todd Primm",
      "John Pinard",
    ],
  ];
  for (const [slug, year, wrong, mentor, right] of fixed) {
    const inFile = awards
      .find((a) => a.slug === slug)
      ?.recipients.find((r) => r.year === year && r.personName === right);
    assert.ok(inFile, `${right} is in the file`);
    const key = storedRecipientKey(slug, {
      year,
      category: inFile.category ?? null,
      placement: inFile.placement ?? null,
      personName: wrong,
      mentor,
    });
    assert.equal(key, recipientKey(year, inFile.category, inFile.placement, right));
  }
});
