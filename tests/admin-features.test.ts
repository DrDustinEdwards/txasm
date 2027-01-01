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

test("every guide has steps, unique names, and steps that name a page of a meeting in the menu", async () => {
  const { GUIDES } = await import("../app/lib/admin-guides");
  const { MEETING_ITEMS } = await import("../app/lib/admin-nav");
  const ids = GUIDES.map((guide) => guide.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const guide of GUIDES) {
    assert.ok(guide.when.trim() && guide.steps.length >= 3, `${guide.title} has steps`);
    const titles = guide.steps.map((step) => step.title);
    assert.equal(new Set(titles).size, titles.length, `${guide.title} repeats a step`);
    for (const step of guide.steps) {
      assert.ok(step.text.trim(), `${step.title} says what to do`);
      assert.ok(!/[\u2014\u2192]/.test(step.text), `${step.title} has no dash or arrow`);
      if (step.page === undefined) continue;
      assert.ok(
        MEETING_ITEMS.some((entry) => entry.id === step.page),
        `${step.page} is a page of a meeting in the menu`,
      );
    }
  }
});

// A tour step points at a part of a page by name. Each name must still be in the code: ours in app/, a list's parts in
// Capsomer's styles, a menu link among the meeting's pages.
test("every tour step points at something the site still draws", async () => {
  const { readFileSync, globSync } = await import("node:fs");
  const { GUIDES, RUNNING_A_MEETING } = await import("../app/lib/admin-guides");
  const { MEETING_ITEMS } = await import("../app/lib/admin-nav");
  const ours = globSync("app/**/*.tsx")
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  const capsomer = globSync("node_modules/capsomer/components/*/*.css")
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  const steps = [
    ...RUNNING_A_MEETING.flatMap((part) => part.steps),
    ...GUIDES.flatMap((g) => g.steps.flatMap((s) => s.show ?? [])),
  ];
  assert.ok(steps.length >= 15);
  for (const { target, title, text } of steps) {
    assert.ok(title.length <= 24 && text.length <= 140, `${title}: a step is a glance, not a page`);
    const link = /^nav a\[href\$?="([^"]+)"\]$/.exec(target)?.[1];
    if (link) {
      const known = MEETING_ITEMS.some((item) => item.href("m").endsWith(link));
      assert.ok(known, `${title}: no menu link ends in ${link}`);
      continue;
    }
    for (const [, kind, name] of target.matchAll(/([#.]|\[data-tour=")([\w-]+)/g)) {
      const found =
        kind === "#"
          ? ours.includes(`id="${name}"`)
          : kind === "."
            ? name.startsWith("cap-")
              ? capsomer.includes(`.${name}`)
              : new RegExp(`className="[^"]*\\b${name}\\b`).test(ours)
            : ours.includes(`data-tour="${name}"`);
      assert.ok(found, `${title}: nothing is named ${name} any more (${target})`);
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

test("a guide's tour runs its pages in the guide's order, from the page it was started on", async () => {
  const { GUIDES, guideTour } = await import("../app/lib/admin-guides");
  const abstracts = GUIDES.find((g) => g.id === "abstracts");
  assert.ok(abstracts);
  // From Abstracts it goes on to Decisions; from Decisions it is that page alone; a page the guide never shows has none.
  assert.deepEqual(
    guideTour(abstracts.steps, "reviewers").map((part) => part.page),
    ["reviewers", "decisions"],
  );
  assert.deepEqual(
    guideTour(abstracts.steps, "decisions").map((part) => part.page),
    ["decisions"],
  );
  assert.deepEqual(guideTour(abstracts.steps, "badges"), []);
  // Steps of one page that follow each other are one stop, every step kept.
  const shown = abstracts.steps.filter((s) => s.page === "reviewers").flatMap((s) => s.show ?? []);
  assert.equal(guideTour(abstracts.steps, "reviewers")[0]?.steps.length, shown.length);
});
