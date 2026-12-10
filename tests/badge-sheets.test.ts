import { test } from "node:test";
import assert from "node:assert/strict";
import { renderBadgeSheets, renderTestSheet, planSheets } from "../app/lib/badge-html";
import { insideSafeArea, layoutBadge, linesNeeded, type FacePerson } from "../app/lib/badge-face";
import {
  BADGE_SHEETS,
  DEFAULT_BADGE_SHEET_ID,
  SAFE_MARGIN,
  badgeSheetById,
  cleanOffset,
  perSheet,
  sheetsFor,
  slotBox,
} from "../app/lib/badge-sheets";
import { LOGO_GROUPS } from "../app/lib/badge-logo";
import { readFileSync } from "node:fs";

// The geometry below is typed from Avery's own template files, read on 2026-12-10 (see badge-sheets.ts and docs/badges.md):
// in PDF points (72 to the inch) for the outlines, and the Word template's exact twips for the check. It is deliberately not
// computed from the data under test.
const PT = 72;
const AVERY_5390_PDF_OUTLINES_PT = [
  [54, 76.5, 306, 236.25],
  [306, 76.5, 558, 236.25],
  [54, 236.25, 306, 396],
  [306, 236.25, 558, 396],
  [54, 396, 306, 555.75],
  [306, 396, 558, 555.75],
  [54, 555.75, 306, 715.5],
  [306, 555.75, 558, 715.5],
] as const;
const AVERY_5392_PDF_OUTLINES_PT = [
  [18, 72, 306, 288],
  [306, 72, 594, 288],
  [18, 288, 306, 504],
  [306, 288, 594, 504],
  [18, 504, 306, 720],
  [306, 504, 594, 720],
] as const;

const outlines = (id: string, offset = { x: 0, y: 0 }) =>
  Array.from({ length: perSheet(badgeSheetById(id)) }, (_, i) => {
    const box = slotBox(badgeSheetById(id), i + 1, offset);
    return [box.left * PT, box.top * PT, (box.left + box.width) * PT, (box.top + box.height) * PT];
  });

test("Avery 5390 slots sit exactly on the outlines in Avery's PDF template", () => {
  assert.equal(DEFAULT_BADGE_SHEET_ID, "avery-5390");
  assert.equal(BADGE_SHEETS[0]?.id, "avery-5390");
  assert.deepEqual(
    outlines("avery-5390"),
    AVERY_5390_PDF_OUTLINES_PT.map((box) => [...box]),
  );
});

test("Avery 5392 slots sit exactly on the outlines in Avery's PDF template", () => {
  assert.deepEqual(
    outlines("avery-5392"),
    AVERY_5392_PDF_OUTLINES_PT.map((box) => [...box]),
  );
});

test("every stock is symmetric on Letter: the same space left and right, above and below", () => {
  for (const sheet of BADGE_SHEETS) {
    const width = sheet.columns * sheet.insertWidth + (sheet.columns - 1) * sheet.gapX;
    const height = sheet.rows * sheet.insertHeight + (sheet.rows - 1) * sheet.gapY;
    assert.equal(sheet.left, (8.5 - width) / 2, sheet.id);
    assert.equal(sheet.top, (11 - height) / 2, sheet.id);
  }
});

test("the fine adjustment moves every slot by hundredths of an inch, and is limited", () => {
  const moved = slotBox(badgeSheetById("avery-5390"), 1, { x: 5, y: -10 });
  assert.equal(moved.left, 0.8);
  assert.equal(moved.top, 0.9625);
  assert.equal(cleanOffset("12.4"), 12);
  assert.equal(cleanOffset("-900"), -50);
  assert.equal(cleanOffset("abc"), 0);
});

test("sheets needed counts the used inserts of the first sheet", () => {
  const sheet = badgeSheetById("avery-5390");
  assert.equal(sheetsFor(sheet, 0, 1), 0);
  assert.equal(sheetsFor(sheet, 8, 1), 1);
  assert.equal(sheetsFor(sheet, 9, 1), 2);
  assert.equal(sheetsFor(sheet, 6, 3), 1);
  assert.equal(sheetsFor(sheet, 7, 3), 2);
  const planned = planSheets(sheet, 7, ["a", "b", "c"]);
  assert.deepEqual(planned, [
    [undefined, undefined, undefined, undefined, undefined, undefined, "a", "b"],
    ["c"],
  ]);
});

const sample = (over: Partial<FacePerson> = {}): FacePerson => ({
  firstName: "Ada",
  lastName: "Example",
  badgeName: null,
  institution: "Example University",
  category: "Faculty",
  qr: [
    [true, false],
    [false, true],
  ],
  ...over,
});

test("the PDF page is Letter with no margin, in inches, with the inserts placed by position", () => {
  const html = renderBadgeSheets({
    meeting: "Spring Meeting",
    sheet: badgeSheetById("avery-5390"),
    offset: { x: 0, y: 0 },
    startSlot: 1,
    badges: [sample()],
    cutLines: false,
  });
  assert.match(html, /@page \{ size: letter; margin: 0; \}/);
  assert.match(html, /\.sheet \{[^}]*width: 8\.5in; height: 11in;/);
  assert.match(html, /left:0\.75in;top:1\.0625in;width:3\.5in;height:2\.21875in/);
  assert.match(html, /data-pagedjs-done="true"/);
  assert.ok(
    !/border:[^;"]*dashed/.test(html.split("</style>")[1] ?? ""),
    "no cut lines unless asked",
  );
  assert.ok(!html.includes("<script"), "no script runs while the page prints");
  const cut = renderBadgeSheets({
    meeting: "M",
    sheet: badgeSheetById("avery-5390"),
    offset: { x: 0, y: 0 },
    startSlot: 1,
    badges: [sample()],
    cutLines: true,
  });
  assert.match(cut, /<body class="cut">/);
});

test("the second sheet's slot 1 and a started sheet's first slot land where the template says", () => {
  const html = renderBadgeSheets({
    meeting: "M",
    sheet: badgeSheetById("avery-5390"),
    offset: { x: 0, y: 0 },
    startSlot: 8,
    badges: [sample(), sample()],
    cutLines: false,
  });
  assert.equal(html.match(/<section class="sheet">/g)?.length, 2);
  assert.ok(html.includes("left:4.25in;top:7.71875in")); // slot 8
  assert.ok(html.includes("left:0.75in;top:1.0625in")); // slot 1 of the next sheet
});

test("the test sheet outlines and numbers every insert", () => {
  const html = renderTestSheet({ sheet: badgeSheetById("avery-5392"), offset: { x: 0, y: 0 } });
  assert.equal(html.match(/class="insert"/g)?.length, 6);
  assert.match(html, /\.test \.insert \{ border: 0\.75pt solid #000/);
  assert.ok(html.includes("left:4.25in;top:4in"));
});

test("content stays 0.125 in inside every insert, however long or short the name", () => {
  const longName = "Maximilian-Alexander";
  const cases: FacePerson[] = [
    sample(),
    sample({ firstName: "Bo", lastName: "Li", institution: null }),
    sample({
      firstName: longName,
      lastName: "Featherstonehaugh-Montgomery-Worthington",
      institution:
        "Department of Microbiology and Molecular Genetics, Example University Health Science Center at Somewhere Long".repeat(
          2,
        ),
      category: "Student Member (Undergraduate) With A Very Long Label",
    }),
    sample({ firstName: "王", lastName: "小明", institution: "示例大学 微生物学系" }),
    sample({ firstName: "محمد", lastName: "العلي" }),
    sample({ badgeName: "Dr. Ada Example-Longname of the Long Names Institute of Wordiness" }),
    sample({ badgeName: "A".repeat(80), qr: null }),
    sample({ firstName: "Ïñtërnâtiônàlizætiøn", lastName: "Ünïcödé" }),
  ];
  for (const sheet of BADGE_SHEETS) {
    for (const person of [...cases, null]) {
      const boxes = layoutBadge(sheet, "TXASM 2026 Annual Meeting With A Long Name", person);
      assert.ok(insideSafeArea(sheet, boxes), `${sheet.id}: ${person?.firstName}`);
      for (const el of boxes) {
        assert.ok(el.x >= SAFE_MARGIN - 1e-9 && el.y >= SAFE_MARGIN - 1e-9);
      }
    }
  }
});

test("a long name takes a smaller size or two lines, never more than the box holds", () => {
  const sheet = badgeSheetById("avery-5390");
  const first = (person: FacePerson) =>
    layoutBadge(sheet, "M", person).find((el) => el.kind === "text" && el.family === "serif");
  const short = first(sample({ firstName: "Bo" }));
  const long = first(sample({ firstName: "Maximilian-Alexander" }));
  assert.ok(short?.kind === "text" && long?.kind === "text" && long.pt < short.pt);
  const custom = first(
    sample({ badgeName: "Dr. Ada Example-Longname of the Long Names Institute" }),
  );
  assert.ok(custom?.kind === "text" && custom.lines === 2);
  assert.ok(linesNeeded("Ada", 40, 3.2) === 1);
  assert.ok(linesNeeded("word ".repeat(30), 20, 3.2) > 3);
});

test("a blank badge has the meeting and logo and no person or code", () => {
  const els = layoutBadge(badgeSheetById("avery-5390"), "Spring Meeting", null);
  assert.ok(els.some((el) => el.kind === "logo"));
  assert.ok(!els.some((el) => el.kind === "qr"));
  assert.ok(els.some((el) => el.kind === "text" && el.text === "Spring Meeting"));
});

test("the logo drawn on the badge is the one in public/txasm-logo.svg", () => {
  const file = readFileSync(new URL("../public/txasm-logo.svg", import.meta.url), "utf8");
  for (const group of LOGO_GROUPS)
    for (const d of group.paths) assert.ok(file.includes(`d="${d}"`));
});
