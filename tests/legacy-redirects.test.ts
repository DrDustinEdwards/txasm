import { test } from "node:test";
import assert from "node:assert/strict";
import { earlyRedirect, legacyRedirect, legacyRedirectResponse } from "../app/lib/legacy-redirects";

test("a meeting's program, abstract book and newsletter keep their old addresses", () => {
  assert.equal(legacyRedirect("/fall-2024-program/"), "/archive/programs/fall-2024-program");
  assert.equal(
    legacyRedirect("/spring-2016-abstracts"),
    "/archive/abstract-books/spring-2016-abstract-book",
  );
  assert.equal(legacyRedirect("/fall-1991-newsletter/"), "/newsletters/fall-1991-newsletter");
});

test("the old /txasm prefix reaches the same page", () => {
  assert.equal(
    legacyRedirect("/txasm/spring-2023-program/"),
    "/archive/programs/spring-2023-program",
  );
});

test("award pages, index pages and old logistics pages land on their closest page", () => {
  assert.equal(legacyRedirect("/thomas-s-matney-award/"), "/awards/thomas-s-matney-award");
  assert.equal(legacyRedirect("/programs/"), "/archive/programs");
  assert.equal(legacyRedirect("/abstracts/"), "/archive/abstract-books");
  assert.equal(legacyRedirect("/registration-2025-fall/"), "/meetings");
  assert.equal(legacyRedirect("/fall-2023-meeting-information/"), "/meetings");
});

test("a PDF linked from the old uploads folder opens its document", () => {
  assert.equal(
    legacyRedirect("/wp-content/uploads/2023/10/Fall-2023-Program-Texas-Branch-ASM-6.pdf"),
    "/documents/fall-2023-program/inline",
  );
  assert.equal(
    legacyRedirect("/wp-content/uploads/2026/03/Spring-2026-Abstracts-Texas-Branch-ASM.pdf"),
    "/documents/spring-2026-abstract-book/inline",
  );
});

test("an address with no old counterpart is not redirected", () => {
  assert.equal(legacyRedirect("/no-such-page"), null);
  assert.equal(legacyRedirect("/"), null);
});

test("an old address answers with a 301 to its new page, and any other with nothing", () => {
  const moved = legacyRedirectResponse("/fall-2024-program");
  assert.equal(moved?.status, 301);
  assert.equal(moved?.headers.get("location"), "/archive/programs/fall-2024-program");
  assert.equal(legacyRedirectResponse("/no-such-page"), null);
});

test("WordPress machine addresses and the breadcrumb parents have a place", () => {
  assert.equal(legacyRedirect("/feed/"), "/rss.xml");
  assert.equal(legacyRedirect("/wp-sitemap.xml"), "/sitemap.xml");
  assert.equal(legacyRedirect("/sitemap_index.xml"), "/sitemap.xml");
  assert.equal(legacyRedirect("/meetings/fall-2026"), "/meetings/fall-2026/program");
  assert.equal(legacyRedirect("/archive"), "/meetings");
  assert.equal(
    legacyRedirectResponse("/feed")?.headers.get("cache-control"),
    "public, max-age=86400",
  );
});

test("an old address with a slash takes one hop, a capitalized hub goes to lowercase, the rest is left alone", () => {
  assert.equal(
    earlyRedirect("/fall-2026-abstracts/")?.headers.get("location"),
    "/archive/abstract-books/fall-2026-abstract-book",
  );
  assert.equal(earlyRedirect("/Meetings")?.headers.get("location"), "/meetings");
  assert.equal(earlyRedirect("/AWARDEES")?.status, 301);
  assert.equal(
    earlyRedirect("/meetings/Fall-2026")?.headers.get("location"),
    "/meetings/fall-2026",
  );
  assert.equal(earlyRedirect("/meetings/fall-2026/abstracts/AbC"), null);
  assert.equal(earlyRedirect("/documents/Some-Slug/inline"), null);
  assert.equal(earlyRedirect("/meetings"), null);
  assert.equal(earlyRedirect("/"), null);
  assert.equal(earlyRedirect("/no-such-page/"), null);
});
