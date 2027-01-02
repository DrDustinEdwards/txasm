import { test } from "node:test";
import assert from "node:assert/strict";
import { asRouteContext, db, request, setUpRouteHarness } from "./route-harness";
import { SITE_ORIGIN } from "../app/lib/site-meta";

// A meeting known only from its printed program has a page (meeting-archive.server.ts), so the sitemap and llms.txt
// list it, as they list /abstracts: the audit found both linked but missing (2026-12-12).
setUpRouteHarness();

const ctx = (path: string) =>
  ({ request: request(path), context: asRouteContext(), params: {} }) as never;

test("the sitemap and llms.txt list /abstracts and a meeting known only from its printed program", async () => {
  await db
    .prepare(
      "INSERT INTO document (id, category, status, source, title, year, season, slug, created_at, updated_at) VALUES ('doc-1961', 'program', 'published', 'uploaded', 'Spring 1961 program', 1961, 'spring', 'program-spring-1961', 1, 1700000000000)",
    )
    .run();
  for (const name of ["sitemap", "llms"]) {
    const { loader } = await import(`../app/routes/${name}`);
    const body = await (await (loader as (a: never) => Promise<Response>)(ctx(`/${name}`))).text();
    // A sitemap <loc> or an llms.txt link, not a mention in passing.
    const listed = (path: string) =>
      body.includes(`<loc>${SITE_ORIGIN}${path}</loc>`) ||
      body.includes(`](${SITE_ORIGIN}${path})`);
    assert.ok(listed("/meetings/spring-1961"), `${name} lists the 1961 meeting`);
    assert.ok(listed("/abstracts"), `${name} lists /abstracts`);
    if (name === "sitemap")
      assert.ok(
        body.includes(`<loc>${SITE_ORIGIN}/meetings/spring-1961</loc><lastmod>2023-11-14`),
        "the 1961 meeting's lastmod is its program's",
      );
  }
});

test("the sitemap lists the library pictures a published page shows", async () => {
  await db
    .prepare(
      "UPDATE page SET html = '<img src=\"/media/2027/0123456789-poster.webp\" alt=\"Posters\">', published_at = 1700000000000 WHERE slug = 'home'",
    )
    .run();
  const { loader } = await import("../app/routes/sitemap");
  const body = await (
    await (loader as (a: never) => Promise<Response>)(ctx("/sitemap.xml"))
  ).text();
  assert.ok(
    body.includes(`<image:loc>${SITE_ORIGIN}/media/2027/0123456789-poster.webp</image:loc>`),
    body.slice(0, 600),
  );
});
