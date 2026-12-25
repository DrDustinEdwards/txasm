import { archiveCategory, categoryPath } from "../app/lib/document-nav";
import { test } from "node:test";
import assert from "node:assert/strict";
import { PAGES } from "../app/lib/page-names";
import {
  awardSlugOf,
  earlyRedirect,
  legacyRedirect,
  legacyRedirectResponse,
} from "../app/lib/legacy-redirects";

test("a meeting's program, abstract book and newsletter keep their old addresses", () => {
  assert.equal(legacyRedirect("/fall-2024-program/"), "/archive/programs/fall-2024-program");
  assert.equal(
    legacyRedirect("/spring-2016-abstracts"),
    "/archive/abstract-books/spring-2016-abstract-book",
  );
  assert.equal(legacyRedirect("/fall-2018-newsletter/"), "/newsletters/fall-2018-newsletter");
});

test("the mislabeled Fall 1991 newsletter goes to the program it is a scan of, in one hop", () => {
  const program = "/archive/programs/fall-1991-program";
  assert.equal(legacyRedirect("/fall-1991-newsletter/"), program);
  assert.equal(legacyRedirect("/newsletters/fall-1991-newsletter"), program);
  const early = earlyRedirect(new Request("https://txasm.test/newsletters/fall-1991-newsletter"));
  assert.equal(early?.headers.get("location"), `https://txasm.test${program}`);
});

test("the old /txasm prefix reaches the same page", () => {
  assert.equal(
    legacyRedirect("/txasm/spring-2023-program/"),
    "/archive/programs/spring-2023-program",
  );
  assert.equal(legacyRedirect("/txasm"), "/");
  assert.equal(legacyRedirect("/txasm/"), "/");
  assert.equal(legacyRedirect("/txasm/branch-officers/"), "/branch-officers");
  assert.equal(legacyRedirect("/txasm/awards"), "/awards");
  assert.equal(legacyRedirect("/txasm/registration"), "/registration");
  assert.equal(legacyRedirect("/txasm//evil.test/"), "/evil.test");
  assert.equal(legacyRedirect("/txasm-logo.svg"), null);
});

test("award pages, index pages and old logistics pages land on their closest page", () => {
  assert.equal(legacyRedirect("/thomas-s-matney-award/"), "/awards/thomas-s-matney-award");
  assert.equal(legacyRedirect("/programs/"), "/meetings?has=program");
  assert.equal(legacyRedirect("/abstracts/"), null, "the abstract search is a page here");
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

const req = (path: string, method = "GET") =>
  new Request(new URL(path, "https://txasm.test"), { method });

test("an old address answers with a 301 to its new page, and any other with nothing", () => {
  const moved = legacyRedirectResponse(req("/fall-2024-program"));
  assert.equal(moved?.status, 301);
  assert.equal(
    moved?.headers.get("location"),
    "https://txasm.test/archive/programs/fall-2024-program",
  );
  assert.equal(legacyRedirectResponse(req("/no-such-page")), null);
});

test("WordPress machine addresses and the breadcrumb parents have a place", () => {
  assert.equal(legacyRedirect("/feed/"), "/rss.xml");
  assert.equal(legacyRedirect("/wp-sitemap.xml"), "/sitemap.xml");
  assert.equal(legacyRedirect("/sitemap_index.xml"), "/sitemap.xml");
  assert.equal(legacyRedirect("/meetings/fall-2026"), null);
  assert.equal(legacyRedirect("/archive"), "/meetings");
  assert.equal(
    legacyRedirectResponse(req("/feed"))?.headers.get("cache-control"),
    "public, max-age=86400",
  );
});

const early = (path: string, method = "GET") => earlyRedirect(req(path, method));

test("an old address with a slash takes one hop, a capitalized hub goes to lowercase, the rest is left alone", () => {
  assert.equal(
    early("/fall-2026-abstracts/")?.headers.get("location"),
    "https://txasm.test/archive/abstract-books/fall-2026-abstract-book",
  );
  assert.equal(early("/Meetings")?.headers.get("location"), "https://txasm.test/meetings");
  // The platform parses this Location as a full address, so it must be one, and the query comes along.
  assert.equal(
    early("/Meetings?q=phage")?.headers.get("location"),
    "https://txasm.test/meetings?q=phage",
  );
  assert.equal(early("/AWARDEES")?.status, 301);
  for (const { path } of Object.values(PAGES).filter((page) => !page.path.includes("?"))) {
    assert.equal(
      early(path.toUpperCase())?.headers.get("location"),
      `https://txasm.test${path}`,
      path,
    );
  }
  assert.equal(
    early("/Newsletters/Fall-1990-Newsletter/")?.headers.get("location"),
    "https://txasm.test/newsletters/fall-1990-newsletter",
  );
  assert.equal(early("/abstracts/AbC/edit"), null, "an abstract's id keeps its case");
  // A form posted to an old address is sent on with its method and body (308), not turned into a GET.
  assert.equal(early("/Meetings", "POST")?.status, 308);
  assert.equal(
    early("/meetings/Fall-2026")?.headers.get("location"),
    "https://txasm.test/meetings/fall-2026",
  );
  assert.equal(early("/meetings/fall-2026/abstracts/AbC"), null);
  assert.equal(early("/documents/Some-Slug/inline"), null);
  assert.equal(early("/meetings"), null);
  assert.equal(early("/"), null);
  assert.equal(early("/no-such-page/"), null);
});

test("the old uploads that are not documents here go to the page that replaced them", () => {
  assert.equal(
    legacyRedirect("/wp-content/uploads/2025/09/TXASM-sponsorship-levels.pdf"),
    "/sponsorship",
  );
  assert.equal(
    legacyRedirect("/wp-content/uploads/2026/09/TXASM-Fall-2026-Announcement.pdf"),
    "/meetings",
  );
  assert.equal(
    legacyRedirect("/wp-content/uploads/2023/10/Visitor-Permit-Saturday.pdf"),
    "/meetings",
  );
  assert.equal(
    legacyRedirect("/wp-content/uploads/2023/10/Visitor-Permit-Thu-Fri.pdf"),
    "/meetings",
  );
});

test("an award address names its slug, so a slug with no award can be left as a 404", () => {
  assert.equal(awardSlugOf("/thomas-s-matney-award/"), "thomas-s-matney-award");
  assert.equal(awardSlugOf("/fall-2024-program"), null);
  assert.equal(awardSlugOf("/nothing"), null);
});

// The platform's gateway reads the hook's answer with `new Request(Location)`, which throws on a bare path and gave the
// visitor a 500 (the audit's N1): every redirect the hook makes, inherited-property names included, must build one.
test("every early redirect's Location builds a Request, as the gateway does with it", () => {
  for (const path of [
    "/Meetings",
    "/Awards?q=x",
    "/meetings/Fall-2026",
    "/fall-2026-abstracts/",
    "/archive/toString",
    "/archive/hasOwnProperty",
    "/archive/Constructor/",
    "/meetings/toString",
    "/Archive/__proto__",
  ]) {
    const moved = early(path);
    if (!moved) continue;
    const location = moved.headers.get("location") ?? "";
    assert.doesNotThrow(() => new Request(location), path);
    assert.equal(moved.status, 301, path);
  }
  assert.ok(early("/archive/toString"), "the capital letter is redirected, not dropped");
});

// A made-up archive address named like a property every object inherits is a miss, so both archive routes answer 404
// (their loaders throw it when there is no category), never a 500; the lowercase redirect a capital letter gets lands there.
test("an archive address named like an inherited property is no category", () => {
  for (const name of [
    "toString",
    "tostring",
    "hasOwnProperty",
    "constructor",
    "__proto__",
    "valueOf",
  ]) {
    assert.equal(archiveCategory(name), undefined, name);
    assert.equal(categoryPath(name), undefined, name);
  }
  assert.equal(archiveCategory("abstract-books"), "abstract_book");
  assert.equal(archiveCategory("programs"), "program");
});
