import { test } from "node:test";
import assert from "node:assert/strict";
import { EDITION, asRouteContext, db, request, setUpRouteHarness } from "./route-harness";
import { insertUser } from "./d1";
import {
  PLAIN_SPEC,
  listHref,
  plainView,
  queryList,
  type ListSpec,
} from "capsomer/behavior/admin-list";

// The list loaders of the admin tables (Stage B): each hands the page one view of its rows, with the filter's counts
// taken from the whole list.
setUpRouteHarness();

const load = (file: string, path: string, params: Record<string, string> = {}) =>
  import(file).then(({ loader }) =>
    loader({ request: request(path, "admin"), params, context: asRouteContext() } as never),
  );

test("Roles lists every grant as one row, counted by role, and filters to one", async () => {
  await db.batch([
    insertUser(db as never, "u-chair", "chair@example.org", "Chair Example"),
    insertUser(db as never, "u-judge", "judge@example.org", "Judge Example"),
    db
      .prepare(
        "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES (?, ?, ?, ?, 'active', 1)",
      )
      .bind("g-chair", "u-chair", "chair", EDITION),
    db
      .prepare(
        "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES (?, ?, ?, ?, 'active', 2)",
      )
      .bind("g-judge", "u-judge", "judge", EDITION),
  ]);
  const file = "../app/routes/admin.editions.$editionId.roles";
  const path = `/admin/editions/${EDITION}/roles`;
  const all = (await load(file, path, { editionId: EDITION })).list;
  assert.deepEqual(all.rows.map((row: { id: string }) => row.id).sort(), [
    "u-chair:chair",
    "u-judge:judge",
  ]);
  assert.deepEqual(all.counts.role, { all: 2, chair: 1, reviewer: 0, judge: 1 });
  const judges = (await load(file, `${path}?role=judge`, { editionId: EDITION })).list;
  assert.deepEqual(
    judges.rows.map((row: { email: string }) => row.email),
    ["judge@example.org"],
  );
  // A role that is not on the list is read as the default.
  assert.equal((await load(file, `${path}?role=nobody`, { editionId: EDITION })).list.total, 2);
});

test("Documents counts each category and lists every document, so none is lost", async () => {
  const insert = db.prepare(
    "INSERT INTO document (id, category, status, source, title, slug, created_at, updated_at, file_kind) VALUES (?, ?, 'published', 'uploaded', ?, ?, 1, 1, ?)",
  );
  await db.batch([
    insert.bind("d-news", "newsletter", "Spring Newsletter", "spring-newsletter", "pdf"),
    insert.bind("d-logo", "brand_image", "Logo", "logo", "image"),
    insert.bind("d-stray", "brand_image", "Stray PDF", "stray-pdf", "pdf"),
  ]);
  const file = "../app/routes/admin.documents";
  const view = (await load(file, "/admin/documents")).list;
  assert.equal(view.all, 3);
  assert.equal(view.counts.category.brand_image, 2);
  assert.equal(view.counts.category.newsletter, 1);
  const logos = (await load(file, "/admin/documents?category=brand_image")).list;
  assert.deepEqual(
    logos.rows.map((row: { title: string }) => row.title),
    ["Logo", "Stray PDF"],
  );
});

test("a short fixed table shows every row with no search, filter or paging", () => {
  const rows = Array.from({ length: 120 }, (_, i) => ({ id: String(i) }));
  const view = plainView(rows);
  assert.equal(view.rows.length, 120);
  assert.equal(view.pageCount, 1);
  assert.equal(view.total, view.all);
  assert.equal(PLAIN_SPEC.sort.key, "order");
});

test("a search box left empty and a filter left at its default add nothing to the address", () => {
  const spec: ListSpec<{ name: string }> = {
    search: (row) => row.name,
    filters: [
      {
        key: "show",
        label: "Show",
        options: [
          { value: "all", label: "All", test: () => true },
          { value: "open", label: "Open", test: () => true },
        ],
      },
    ],
    sorts: { name: (row) => row.name },
    sort: { key: "name", dir: "asc" },
    perPage: 10,
  };
  const { state } = queryList([{ name: "a" }], new URL("http://x/?q=a&show=open"), spec);
  assert.equal(listHref("/l", spec, state, { q: "", filters: { show: "all" } }), "/l");
});
