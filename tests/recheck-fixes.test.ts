import { test } from "node:test";
import assert from "node:assert/strict";
import { withDeadlineYear } from "../app/lib/nominations";
import { resolveSettings } from "../app/lib/data-access/settings";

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
