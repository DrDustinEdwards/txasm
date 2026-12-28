import { test } from "node:test";
import assert from "node:assert/strict";
import { moveName, plainTitle } from "../app/lib/a11y-names";
import { cityButtonName } from "../app/lib/trail";
import { isScannedDocument, pageHasText, parseViewer } from "../app/lib/pdf-text";
import { LIMITATIONS, statementHtml } from "../app/lib/accessibility-statement";
import { PAGES } from "../app/lib/page-names";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

test("a move button's name starts with its visible label and says which row it moves", () => {
  assert.equal(moveName("Up", "Opening session", "earlier"), "Up: move Opening session earlier");
  assert.equal(moveName("Down", "  ", "later"), "Down: move this session later");
});

test("a Trail dot's name says the city, the count and the span of years", () => {
  assert.equal(cityButtonName("Austin", [1941, 2008, 1990]), "Austin, 3 meetings, 1941–2008");
  assert.equal(cityButtonName("Waco", [1950]), "Waco, 1 meeting, 1950");
  assert.equal(cityButtonName("Nowhere", []), "Nowhere, no meetings");
});

test("the PDF viewer's readouts are read back as a page and a zoom", () => {
  assert.deepEqual(parseViewer("Page 3 of 43", "120%"), { page: 3, pages: 43, scale: 1.2 });
  assert.equal(parseViewer("Loading", "120%"), null);
  assert.equal(parseViewer("Not loaded", "120%"), null);
});

test("a page with only whitespace has no text, and the known scans are named", () => {
  assert.equal(pageHasText([" ", "\n", ""]), false);
  assert.equal(pageHasText([" ", "Texas"]), true);
  assert.equal(isScannedDocument("fall-1991-newsletter"), true);
  assert.equal(isScannedDocument("fall-2025-program"), false);
});

test("the accessibility statement claims no screen-reader testing and names its limits", () => {
  const { html, body } = statementHtml("txasm.org");
  for (const text of [html, body]) {
    assert.doesNotMatch(text, /tested with screen-reader/);
    assert.doesNotMatch(text, /live accessibility check/);
    assert.match(text, /no one has yet tested them with a screen reader/);
  }
  assert.match(html, /Known Limitations/);
  for (const item of LIMITATIONS) assert.ok(html.includes(item.slice(0, 40)));
});

test("the accessibility statement's title and headings are in Title Case, and it opens with no slogan", () => {
  const { title, html, body } = statementHtml("txasm.org");
  assert.equal(title, "Accessibility Statement");
  for (const heading of ["Measures We Take", "Known Limitations", "Tell Us About a Problem"]) {
    assert.ok(html.includes(`<h2>${heading}</h2>`), heading);
    assert.ok(body.includes(`## ${heading}\n`), heading);
  }
  for (const text of [html, body]) assert.doesNotMatch(text, /is built to be accessible\./);
});

test("a rich-text title becomes plain words for a link's hidden name", () => {
  assert.equal(plainTitle("Gut <em>E. coli</em> &amp; biofilms", "x"), "Gut E. coli & biofilms");
  assert.equal(plainTitle("<em> </em>", "untitled draft"), "untitled draft");
});

test("each public page has one name, the old site's where it had one, and no page spells another", () => {
  assert.equal(PAGES.awardees.name, "Awardees");
  assert.equal(PAGES.awardNominations.name, "Award Nominations");
  assert.equal(PAGES.officers.name, "Branch Officers");
  assert.equal(PAGES.registration.name, "Registration");
  assert.equal(PAGES.meetings.name, "Meetings");
  const files = ["app/routes", "app/components"].flatMap((dir) =>
    readdirSync(dir)
      .filter((f) => f.endsWith(".tsx") && !f.startsWith("admin."))
      .map((f) => join(dir, f)),
  );
  const others = [
    '"All Meetings"',
    '"Search Abstracts"',
    "Award Recipients",
    '"Nominations"',
    "Branch officers",
    "Registration Information<",
    "TX ASM",
  ];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const other of others) assert.ok(!source.includes(other), `${file}: ${other}`);
  }
});

test("the public CSS reads only tokens that exist, wins without !important, and breaks at three widths", () => {
  const sheets = ["app/app.css", ...readdirSync("app/styles").map((f) => join("app/styles", f))];
  for (const file of sheets) {
    const css = readFileSync(file, "utf8");
    assert.doesNotMatch(css, /var\(--bg\b/, `${file} reads --bg, which no theme defines`);
    assert.doesNotMatch(css, /var\(--radius-2\b/, `${file} reads --radius-2, which is not a token`);
    // The one override: the PDF's unseen text layer keeps its spacing over a reader's own, or it slides off its words.
    const own = css.replace(
      /\n\.pdf-stage \.textLayer :is\(span, br\) \{\n {2}letter-spacing[^}]*\}/,
      "",
    );
    assert.doesNotMatch(own, /!important/, `${file} uses !important`);
    assert.doesNotMatch(css, /@media \((min|max)-width/, `${file} uses min-width or max-width`);
    for (const [, query] of css.matchAll(/@media \((width[^)]*)\)/g)) {
      assert.match(query, /^width (<|>=) (30|48|60)rem$/, `${file}: @media (${query})`);
    }
  }
});
