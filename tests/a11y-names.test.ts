import { test } from "node:test";
import assert from "node:assert/strict";
import { moveName, plainTitle } from "../app/lib/a11y-names";
import { cityButtonName } from "../app/lib/trail";
import { isScannedDocument, pageHasText, pagesLabel, parseViewer } from "../app/lib/pdf-text";
import { LIMITATIONS, statementHtml } from "../app/lib/accessibility-statement";

test("a move button's name starts with its visible label and says which row it moves", () => {
  assert.equal(moveName("Up", "Opening session", "earlier"), "Up: move Opening session earlier");
  assert.equal(moveName("Down", "  ", "later"), "Down: move this session later");
});

test("a Trail dot's name says the city, the count and the span of years", () => {
  assert.equal(cityButtonName("Austin", [1941, 2008, 1990]), "Austin, 3 meetings, 1941 to 2008");
  assert.equal(cityButtonName("Waco", [1950]), "Waco, 1 meeting, 1950");
  assert.equal(cityButtonName("Nowhere", []), "Nowhere, no meetings");
});

test("the PDF viewer's readouts are read back as a page and a zoom", () => {
  assert.deepEqual(parseViewer("Page 3 of 43", "120%"), { page: 3, pages: 43, scale: 1.2 });
  assert.equal(parseViewer("Loading", "120%"), null);
  assert.equal(parseViewer("Not loaded", "120%"), null);
  assert.equal(pagesLabel(1), "1 page");
  assert.equal(pagesLabel(43), "43 pages");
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
  assert.match(html, /Known limitations/);
  for (const item of LIMITATIONS) assert.ok(html.includes(item.slice(0, 40)));
});

test("a rich-text title becomes plain words for a link's hidden name", () => {
  assert.equal(plainTitle("Gut <em>E. coli</em> &amp; biofilms", "x"), "Gut E. coli & biofilms");
  assert.equal(plainTitle("<em> </em>", "untitled draft"), "untitled draft");
});
