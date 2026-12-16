import { test } from "node:test";
import assert from "node:assert/strict";
import { asRouteContext, db, request, setUpRouteHarness } from "./route-harness";

// The History page's loader and its document pages. The other route handlers are in routes.test.ts.
setUpRouteHarness();

test("the History page sorts documents into histories, letterheads and other branches, and the newsletters into a year table", async () => {
  const docs: Array<[string, string, string, number, string | null]> = [
    ["other", "published", "later-history", 1974, null],
    ["other", "published", "earlier-history", 1961, null],
    ["other", "published", "letterhead-test", 1994, null],
    ["other", "published", "other-branches-test-news", 1984, null],
    ["other", "draft", "draft-history", 1960, null],
    ["newsletter", "published", "old-issue-history", 1950, "fall"],
    ["newsletter", "published", "new-fall-history", 1990, "fall"],
    ["newsletter", "published", "new-spring-history", 1990, "spring"],
  ];
  await db.batch(
    docs.map(([category, status, slug, year, season], i) =>
      db
        .prepare(
          "INSERT INTO document (id, category, status, source, title, r2_key, file_name, slug, year, season, created_at, updated_at) VALUES (?, ?, ?, 'uploaded', ?, ?, ?, ?, ?, ?, 5, 5)",
        )
        .bind(
          `d-his${i}`,
          category,
          status,
          slug,
          `his${i}.pdf`,
          `his${i}.pdf`,
          slug,
          year,
          season,
        ),
    ),
  );
  await db.batch([
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-his1', 'fall-1901', 'Fall 1901', 'fall', 1901, 'archived', 1, 1), ('ed-his2', 'spring-1903', 'Spring 1903', 'spring', 1903, 'archived', 1, 1)",
    ),
  ]);
  const { loader } = await import("../app/routes/history");
  const data = (await loader({
    request: request("/history"),
    params: {},
    context: asRouteContext(),
  } as never)) as unknown as Record<
    string,
    { slug?: string; year?: number; spring?: string; fall?: string }[]
  > & { counts: { meetings: number; firstYear: number | null; cities: number; abstracts: number } };
  // The figures under "The record on this site" count the meetings the site holds, first and last year included.
  assert.equal(data.counts.meetings >= 2, true);
  assert.equal(data.counts.firstYear, 1901);
  assert.deepEqual(
    data.histories!.map((d) => d.slug).filter((s) => s?.endsWith("-history")),
    ["later-history", "earlier-history"],
  );
  assert.deepEqual(
    data.letterheads!.map((d) => d.slug),
    ["letterhead-test"],
  );
  assert.deepEqual(
    data.branches!.map((d) => d.slug),
    ["other-branches-test-news"],
  );
  assert.deepEqual(
    data.newsletters!.filter((r) => r.year === 1990 || r.year === 1950),
    [
      { year: 1990, fall: "new-fall-history", spring: "new-spring-history" },
      { year: 1950, fall: "old-issue-history" },
    ],
  );
  const { loader: page } = await import("../app/routes/history.$slug");
  const load = (slug: string) =>
    Promise.resolve(
      page({
        request: request(`/history/${slug}`),
        params: { slug },
        context: asRouteContext(),
      } as never),
    );
  assert.equal(((await load("later-history")) as { basePath: string }).basePath, "/history");
  // Each of these is the only document of its group, so neither has a neighbor: without the series filter,
  // the letterhead would point to the other branches' newsletter and the other way round.
  for (const slug of ["letterhead-test", "other-branches-test-news"]) {
    const { prev, next } = (await load(slug)) as { prev: unknown; next: unknown };
    assert.deepEqual([prev, next], [null, null]);
  }
  await assert.rejects(load("draft-history"));
});

test("the old Newsletters list address moves to the newsletters table on History", async () => {
  const { loader } = await import("../app/routes/newsletters");
  try {
    loader();
    assert.fail("the loader should redirect");
  } catch (thrown) {
    const res = thrown as Response;
    assert.equal(res.status, 301);
    assert.equal(res.headers.get("location"), "/history#newsletters");
  }
});
