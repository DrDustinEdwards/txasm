import { test } from "node:test";
import assert from "node:assert/strict";
import {
  asRouteContext,
  db,
  refusal,
  request,
  setUpRouteHarness,
  workerEnv,
} from "./route-harness";

// The Features page in the admin area: its data is whole and links only to pages that exist, and only a person who may
// enter the admin area can open it.
setUpRouteHarness();

type Entry = { path?: string; children?: Entry[] };

async function routePatterns(): Promise<string[]> {
  const { default: routes } = await import("../app/routes");
  const found: string[] = [];
  const walk = (entries: Entry[], base: string) => {
    for (const entry of entries) {
      const path = [base, entry.path].filter(Boolean).join("/");
      if (entry.path !== undefined) found.push(`/${path}`.replace(/\/+$/, "") || "/");
      walk(entry.children ?? [], path);
    }
  };
  walk(routes as unknown as Entry[], "");
  return [...found, "/"];
}

const SMALL_WORDS = new Set(["a", "an", "and", "of", "the", "in", "to", "for", "with", "on", "or"]);

test("every section has an intro and cards, every card has a short Title Case name and a known tag, and every link names a page that exists", async () => {
  const { FEATURE_SECTIONS, FEATURE_TAGS } = await import("../app/lib/admin-features");
  const { MEETING_ITEMS } = await import("../app/lib/admin-nav");
  const patterns = await routePatterns();
  assert.ok(FEATURE_SECTIONS.length >= 8);
  const ids = FEATURE_SECTIONS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const section of FEATURE_SECTIONS) {
    assert.ok(section.title.trim(), "a section has a title");
    assert.ok(section.intro.trim(), `${section.title} has an intro`);
    assert.ok(section.items.length > 0, `${section.title} has items`);
    const names = section.items.map((item) => item.name);
    assert.equal(new Set(names).size, names.length, `${section.title} repeats a name`);
    for (const item of section.items) {
      const words = item.name.trim().split(/\s+/);
      assert.ok(words.length >= 1 && words.length <= 5, `${item.name} is at most 5 words`);
      words.forEach((word, i) =>
        assert.ok(
          /^[A-Z0-9]/.test(word) || (i > 0 && SMALL_WORDS.has(word)),
          `${item.name} is Title Case`,
        ),
      );
      assert.ok(item.text.trim(), `${item.name} has text`);
      assert.ok(
        (FEATURE_TAGS as readonly string[]).includes(item.tag),
        `${item.name} has a known tag`,
      );
      if (item.page !== undefined) {
        assert.ok(
          MEETING_ITEMS.some((entry) => entry.id === item.page),
          `${item.page} is a page of a meeting in the menu`,
        );
      }
      if (item.to === undefined) continue;
      assert.ok(item.label?.trim(), `${item.to} has a label`);
      assert.ok(patterns.includes(item.to), `${item.to} is a route in app/routes.ts`);
    }
  }
});

test("the area names the page uses are the data access's", async () => {
  const { AREA_NAMES } = await import("../app/lib/admin-features");
  const { OFFICER_AREA_NAMES } = await import("../app/lib/data-access/core");
  assert.deepEqual(AREA_NAMES, OFFICER_AREA_NAMES);
});

test("the page opens for an admin, an officer and a chair, and is refused to anyone else", async () => {
  const { loader } = await import("../app/routes/admin.features");
  const load = (who?: string) =>
    loader({
      request: request("/admin/features", who),
      params: {},
      context: asRouteContext(),
    } as never);

  const signedOut = await refusal(() => load());
  assert.ok(signedOut && signedOut.status >= 300 && signedOut.status < 400);
  assert.equal((await refusal(() => load("reader")))?.status, 403);
  await load("admin");

  const reader = (await db
    .prepare("SELECT id FROM user WHERE email = 'reader@example.com'")
    .first<{ id: string }>())!;
  const edition = (await db.prepare("SELECT id FROM edition LIMIT 1").first<{ id: string }>())!;

  // A reviewer or judge alone does not enter the admin area.
  await db
    .prepare(
      "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g-rev', ?, 'reviewer', ?, 'active', 1)",
    )
    .bind(reader.id, edition.id)
    .run();
  assert.equal((await refusal(() => load("reader")))?.status, 403);

  await db
    .prepare(
      "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g-chair', ?, 'chair', ?, 'active', 1)",
    )
    .bind(reader.id, edition.id)
    .run();
  await load("reader");
  await db.prepare("UPDATE role_grant SET status = 'revoked' WHERE id = 'g-chair'").run();
  assert.equal((await refusal(() => load("reader")))?.status, 403);

  const { getDataAccess } = await import("../app/lib/data-access");
  const da = getDataAccess(workerEnv as unknown as Env);
  const admin = { userId: "admin", grants: [{ role: "admin", editionId: null }] } as never;
  const line = await da.branchOfficers.create(admin, {
    section: "officer",
    role: "Treasurer",
    name: "Sample Officer",
    sortOrder: 1,
  });
  await da.officerAccess.set(admin, line.id, { email: "reader@example.com", areas: ["awards"] });
  await load("reader");
});
