// The printable books enforce Trusted Types through site-runtime's Paged.js policy, which passes Paged.js 0.4.3's page
// frame and nothing else. A new polyfill whose frame differs would stop every book at its first page, with nothing to
// say why, so the self-hosted file must still contain the frame the policy names.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PAGED_JS_PAGE_TEMPLATE } from "@dustinedwards/site-runtime/print-pdf";
import { PAGED_JS_PATH } from "../app/lib/paged";
import { printBaseStyles } from "../app/lib/cover";
import { renderArrangedBook } from "../app/lib/book";

test("the self-hosted Paged.js writes the page frame the Trusted Types policy passes", () => {
  const polyfill = readFileSync(new URL(`../public${PAGED_JS_PATH}`, import.meta.url), "utf8");
  assert.ok(polyfill.includes(`const TEMPLATE = \`${PAGED_JS_PAGE_TEMPLATE}\`;`));
});

test("the book's contents prints page numbers: nothing in its content rules is unknown to Chromium", () => {
  const html = renderArrangedBook({
    edition: {
      name: "M",
      season: "spring",
      year: 2027,
      meetingStartsAt: null,
      meetingEndsAt: null,
      venueName: null,
      city: null,
    },
    status: "published",
    sections: [{ id: "s", title: "Orals", codeRange: "UO 1", entries: [] }],
    authorIndex: [],
    entryCount: 1,
  });
  assert.ok(html.includes("content: target-counter(attr(href), page);"));
  // leader() voids the whole declaration, which printed a contents page without numbers.
  assert.ok(!html.includes("leader("));
  // The first section starts its own page; a break after the contents too left a blank one.
  assert.ok(!/\.toc\s*\{[^}]*break-after/.test(html));
});

test("a meeting name cannot close the book's style element", () => {
  assert.ok(!printBaseStyles("Spring </style><script>x</script>").includes("</style>"));
});
