import { test } from "node:test";
import assert from "node:assert/strict";
import { asRouteContext, db, request, setUpRouteHarness } from "./route-harness";

// A meeting known only from its printed program has a page (meeting-archive.server.ts), so the sitemap and llms.txt
// list it, as they list /abstracts: the audit found both linked but missing (2026-12-12).
setUpRouteHarness();

const ctx = (path: string) =>
  ({ request: request(path), context: asRouteContext(), params: {} }) as never;

test("the sitemap and llms.txt list /abstracts and a meeting known only from its printed program", async () => {
  await db
    .prepare(
      "INSERT INTO document (id, category, status, source, title, year, season, slug, created_at, updated_at) VALUES ('doc-1961', 'program', 'published', 'uploaded', 'Spring 1961 program', 1961, 'spring', 'program-spring-1961', 1, 1)",
    )
    .run();
  for (const name of ["sitemap", "llms"]) {
    const { loader } = await import(`../app/routes/${name}`);
    const body = await (await (loader as (a: never) => Promise<Response>)(ctx(`/${name}`))).text();
    assert.ok(body.includes("/meetings/spring-1961"), `${name} lists the 1961 meeting`);
    assert.ok(/\/abstracts[<\s)]/.test(body), `${name} lists /abstracts`);
  }
});
