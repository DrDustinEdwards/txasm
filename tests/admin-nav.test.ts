import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MEETING_ITEMS,
  PLATFORM_ITEMS,
  currentLinkId,
  navFor,
  phoneTabsFor,
  type NavWho,
} from "../app/lib/admin-nav";
import { chairSteps } from "../app/lib/chair-pages";
import { OFFICER_AREAS } from "../app/lib/data-access/core";
import { readFolded, writeFolded } from "capsomer/admin-shell-fold";
import { NAV_FOLD_COOKIE } from "../app/lib/admin-nav";

// The admin menu is data (app/lib/admin-nav.ts). These tests read it for each kind of person and check it against the
// routes' own guards, so a menu can never list a page its reader would be refused.
const none: NavWho = {
  isAdmin: false,
  isReviewer: false,
  isJudge: false,
  isChair: false,
  areas: [],
  chairOf: [],
};
const admin: NavWho = { ...none, isAdmin: true, isChair: true };
const treasurer: NavWho = { ...none, areas: ["registrations"] };
const chair: NavWho = { ...none, isChair: true, chairOf: ["ed-a"] };

const tree = (who: NavWho, edition?: string) => {
  const out: Record<string, string[]> = {};
  for (const l of navFor(who, edition, "2027 Spring Meeting")) {
    (out[l.group ?? "(top)"] ??= []).push(l.label);
  }
  return out;
};

test("an admin outside a meeting sees the platform in plain-word groups", () => {
  assert.deepEqual(tree(admin), {
    "(top)": ["Home"],
    People: ["People", "Members", "Names to Review", "School Names", "Branch Officers"],
    Content: ["Documents", "Awards", "Trail"],
    Mail: ["Messages", "Email Forwards"],
    "Site Setup": ["Settings", "Features", "Media Kit"],
  });
});

test("an admin inside a meeting sees every one of the meeting's pages, grouped by phase, under its name", () => {
  assert.deepEqual(tree(admin, "ed-a"), {
    "(top)": ["Home"],
    "2027 Spring Meeting": ["Overview", "Planning"],
    Setup: ["Settings", "Fees", "Abstract Categories", "Roles"],
    Registration: ["Registrations", "Check-In", "Payments", "Badges"],
    Abstracts: [
      "Reviewers",
      "Decisions",
      "Presenters",
      "Judging",
      "Judging Rubric",
      "Judging Results",
    ],
    Program: ["Program", "Speakers", "Sponsors", "Abstract Book", "Certificates", "Who Served"],
    Communication: ["Emails"],
    People: ["People", "Members", "Names to Review", "School Names", "Branch Officers"],
    Content: ["Documents", "Awards", "Trail"],
    Mail: ["Messages", "Email Forwards"],
    "Site Setup": ["Settings", "Features", "Media Kit"],
  });
});

test("an officer with one area sees that area's pages and no others", () => {
  assert.deepEqual(tree(treasurer), { "(top)": ["Home"], "Site Setup": ["Features", "Media Kit"] });
  assert.deepEqual(tree(treasurer, "ed-a"), {
    "(top)": ["Home"],
    "2027 Spring Meeting": ["Overview", "Planning"],
    Setup: ["Fees"],
    Registration: ["Registrations", "Check-In", "Payments", "Badges"],
    "Site Setup": ["Features", "Media Kit"],
  });
  assert.deepEqual(tree({ ...none, areas: ["messages"] }), {
    "(top)": ["Home"],
    Mail: ["Messages"],
    "Site Setup": ["Features", "Media Kit"],
  });
});

test("a chair of one meeting sees that meeting's chair pages and nothing of another meeting", () => {
  const own = tree(chair, "ed-a");
  assert.deepEqual(own["2027 Spring Meeting"], ["Overview", "Planning"]);
  assert.ok(own.Abstracts && own.Program && own.Communication && own.Registration);
  assert.equal(own.Setup, undefined, "fees, categories, roles and settings are not a chair's");
  assert.equal(own["(top)"]?.[0], "Chair Portal");
  // Another meeting's address lists no page of it: every one would be a 403.
  assert.deepEqual(tree(chair, "ed-b"), {
    "(top)": ["Chair Portal"],
    "Site Setup": ["Features", "Media Kit"],
  });
  assert.deepEqual(tree(none), {});
});

test("a reviewer and a judge find their own queues", () => {
  const who = { ...none, isReviewer: true, isJudge: true };
  assert.deepEqual(tree(who), { Reviewing: ["My Reviews", "My Judging"] });
});

test("group labels are unique, no page appears twice, no two pages share an icon, and there is no New Meeting item", () => {
  const all = [...PLATFORM_ITEMS, ...MEETING_ITEMS];
  const icons = all.map((i) => i.icon);
  assert.equal(new Set(icons).size, icons.length, "an icon is used twice");
  // The pictures too: the layout maps each name to a glyph.
  const layout = readFileSync(new URL("../app/routes/admin.layout.tsx", import.meta.url), "utf8");
  const map = /const ICONS[^{]*\{([^}]*)\}/.exec(layout)![1]!;
  const glyphs = [...map.matchAll(/: (icon\w+)/g)].map((m) => m[1]);
  assert.equal(glyphs.length, icons.length);
  assert.equal(new Set(glyphs).size, glyphs.length, "a glyph is drawn twice");
  const links = navFor(admin, "ed-a", "2027 Spring Meeting");
  const hrefs = links.map((l) => l.href);
  assert.equal(new Set(hrefs).size, hrefs.length);
  assert.equal(new Set(links.map((l) => l.id)).size, links.length);
  assert.ok(!links.some((l) => /new meeting/i.test(l.label)));
  // A group's links sit together: the shell makes a new group where the name changes, and two with one name collide.
  const seen: string[] = [];
  for (const l of links) if (seen.at(-1) !== l.group) seen.push(l.group ?? "");
  assert.equal(new Set(seen).size, seen.length, `a group is split: ${seen.join(", ")}`);
});

test("the phone's bar holds the four pages used most where the person is", () => {
  const tabs = (who: NavWho, edition?: string) =>
    phoneTabsFor(navFor(who, edition, "M"), edition !== undefined).map((l) => l.label);
  assert.deepEqual(tabs(admin), ["Home", "People", "Messages", "Members"]);
  assert.deepEqual(tabs(admin, "ed-a"), ["Overview", "Registrations", "Check-In", "Reviewers"]);
  // Without those pages the next ones in use take their place, never fewer than the person has.
  assert.deepEqual(tabs(treasurer, "ed-a"), ["Overview", "Registrations", "Check-In", "Fees"]);
  assert.deepEqual(tabs(chair, "ed-a"), ["Overview", "Registrations", "Check-In", "Reviewers"]);
  assert.deepEqual(tabs({ ...none, areas: ["awards"] }), [
    "Home",
    "Awards",
    "Features",
    "Media Kit",
  ]);
});

test("every page the chair's front door lists is in the menu, under the same name", () => {
  const links = navFor(chair, "ed-a");
  for (const group of chairSteps("ed-a")) {
    for (const step of group.steps) {
      const found = links.find((l) => l.href === step.to);
      assert.ok(found, `${step.to} is not in the menu`);
      assert.equal(found.label, step.label);
    }
  }
});

// The routes' own guards, read from their source, against the menu's rules.
const routesText = readFileSync(new URL("../app/routes.ts", import.meta.url), "utf8");
const routeFiles = new Map(
  [...routesText.matchAll(/route\(\s*"([^"]+)",\s*"routes\/([^"]+)"/g)].map((m) => [m[1]!, m[2]!]),
);
const guardOf = (file: string) => {
  // The page's loader is what opens it; an action may ask for more.
  const text = readFileSync(new URL(`../app/routes/${file}`, import.meta.url), "utf8").split(
    "export async function action",
  )[0]!;
  const area = /requireArea(?:Edition)?\(\s*request,\s*(?:"(\w+)"|[^,]+,\s*"(\w+)")/.exec(text);
  if (area) return `area:${area[1] ?? area[2]}`;
  if (/requireAdmin(?:Edition)?\(/.test(text)) return "admin";
  if (/requireRegistrations(?:Edition)?\(/.test(text)) return "registrations";
  if (/requireChair(?:Edition|Form)?\(/.test(text)) return "chair";
  if (/requireMeetingRead\(|requireAdminEntry\(/.test(text)) return "entry";
  return "other";
};
const ruleKind = (rule: object) => {
  if ("area" in rule) return `area:${rule.area}`;
  if ("admin" in rule) return "admin";
  if ("registrations" in rule) return "registrations";
  if ("chair" in rule) return "chair";
  if ("entry" in rule) return "entry";
  return "other";
};
const pattern = (href: string) =>
  href.replace(/^\/admin\/editions\/[^/]+/, "/admin/editions/:editionId").slice(1);

test("each menu page's rule is the guard its route makes", () => {
  const items = [
    ...PLATFORM_ITEMS.map((i) => ({ i, href: i.href("") })),
    ...MEETING_ITEMS.map((i) => ({ i, href: i.href("ed-a") })),
  ];
  // The home page, the chair's door and the reviewer's and judge's queues are guarded by what the person holds, not
  // by one grant; their routes are tested where they are.
  const own = new Set(["/admin", "/chair", "/review", "/judging"]);
  for (const { i, href } of items) {
    if (own.has(href)) continue;
    const file = routeFiles.get(pattern(href));
    assert.ok(file, `${href} is not a route`);
    assert.equal(ruleKind(i.rule), guardOf(file), `${i.label} (${file})`);
  }
});

test("every admin route is either in the menu or a page reached from one that is", () => {
  const inMenu = new Set(
    [...PLATFORM_ITEMS.map((i) => i.href("")), ...MEETING_ITEMS.map((i) => i.href("X"))].map(
      pattern,
    ),
  );
  // Reached from inside a listed page, or a download or sign-in step, never a page of its own to open.
  const reached = new Map([
    ["admin/awards/:slug", "an award, from the Awards list"],
    ["admin/awards/:slug/recipients/:recipientId", "a recipient, from its award"],
    ["admin/officers/:officerId", "an officer, from Branch Officers"],
    ["admin/documents/:documentId", "a document, from Documents"],
    ["admin/people/:id", "a person, from People"],
    ["admin/editions/new", "the New Meeting button on Home"],
    ["admin/editions/:editionId/categories/:categoryId", "a fee, from Fees"],
    ["admin/editions/:editionId/registrations/new", "Add Registration, from Registrations"],
    [
      "admin/editions/:editionId/registrations/:registrationId",
      "a registration, from Registrations",
    ],
    [
      "admin/editions/:editionId/registrations/:registrationId/change",
      "a registration's page, from Registrations",
    ],
    ["admin/editions/:editionId/planning/budget", "a tab of Planning"],
    ["admin/editions/:editionId/planning/venue", "a tab of Planning"],
    ["admin/editions/:editionId/review/:abstractId", "an abstract, from Reviewers"],
    ["admin/access", "Cloudflare Access sign-in"],
    ["admin/access/drift", "the Access drift check"],
    ["admin/editions/:editionId/book/preview", "the book's preview, from Abstract Book"],
    ["admin/editions/:editionId/book/download", "a download"],
    ["admin/editions/:editionId/program-document/download", "a download"],
    ["admin/editions/:editionId/registrations/export", "a download"],
    ["admin/editions/:editionId/payments/export", "a download"],
    ["admin/editions/:editionId/badges/pdf", "a download"],
    ["admin/members/export", "a download"],
    ["admin/editions/:editionId/judging/results/export", "a download"],
    ["admin/editions/:editionId/abstracts/export", "a download"],
    ["chair", "the chair's door, in the menu for a chair"],
    ["admin", "Home"],
  ]);
  for (const route of routeFiles.keys()) {
    if (!route.startsWith("admin") && route !== "chair") continue;
    if (route === "admin") continue;
    assert.ok(inMenu.has(route) || reached.has(route), `${route} is not reachable from the menu`);
  }
  assert.ok(
    routeFiles.has("admin/editions/:editionId/settings"),
    "the settings page has its route",
  );
});

test("a folded group is remembered in a cookie, names intact", () => {
  const folded = ["Content", "Site Setup", "2027 Spring Meeting, Part 1"];
  const header = `theme=dark; ${writeFolded(folded, NAV_FOLD_COOKIE).split(";")[0]}`;
  assert.deepEqual(readFolded(header, NAV_FOLD_COOKIE), folded);
  assert.deepEqual(readFolded(null, NAV_FOLD_COOKIE), []);
  assert.deepEqual(readFolded(`${NAV_FOLD_COOKIE}=%E0%A4%A`, NAV_FOLD_COOKIE), []);
  assert.equal(OFFICER_AREAS.length, 6);
});

test("Media Kit is shown to exactly the people who see Features", () => {
  for (const who of [admin, treasurer, chair, { ...none, areas: ["awards"] }, none] as NavWho[]) {
    const names = (list: ReturnType<typeof navFor>) => list.map((l) => l.label);
    const links = navFor(who);
    assert.equal(names(links).includes("Media Kit"), names(links).includes("Features"));
  }
  assert.ok(navFor(admin).some((l) => l.label === "Media Kit" && l.href === "/admin/media-kit"));
});

test("one page is current: a page under another's address is its own, and Home and Overview only on their own address", () => {
  const platform = navFor(admin);
  const now = (path: string, links = platform) =>
    links.find((l) => l.id === currentLinkId(links, path))?.label;
  assert.equal(now("/admin"), "Home");
  assert.equal(now("/admin/people"), "People");
  assert.equal(now("/admin/people/"), "People");
  assert.equal(now("/admin/people/p-1"), "People");
  assert.equal(now("/admin/people/review"), "Names to Review");
  assert.equal(now("/admin/people/schools"), "School Names");
  assert.equal(now("/admin/members"), "Members");
  assert.equal(now("/admin/nowhere"), undefined);
  const meeting = navFor(admin, "ed-a", "2027 Spring Meeting");
  assert.equal(now("/admin/editions/ed-a", meeting), "Overview");
  assert.equal(now("/admin/editions/ed-a/planning/budget", meeting), "Planning");
  assert.equal(now("/admin/editions/ed-a/registrations", meeting), "Registrations");
  assert.equal(now("/admin/editions/ed-a/registrations/r-1", meeting), "Registrations");
});

test("the loading screen shows on a move to another admin page, never after a form post or within the same page", async () => {
  const { adminSplashWanted } = await import("../app/lib/admin-splash");
  const going = (pathname: string, formMethod?: string) =>
    ({ state: "loading", formMethod, location: { pathname } }) as const;
  assert.equal(adminSplashWanted(going("/admin/people"), "/admin"), true);
  assert.equal(adminSplashWanted(going("/admin/people/"), "/admin/members"), true);
  assert.equal(adminSplashWanted(going("/admin/people"), "/admin/people/"), false);
  assert.equal(adminSplashWanted(going("/admin/people", "POST"), "/admin/people/x"), false);
  assert.equal(adminSplashWanted(going("/meetings"), "/admin"), false);
  assert.equal(adminSplashWanted({ state: "idle" }, "/admin"), false);
});
