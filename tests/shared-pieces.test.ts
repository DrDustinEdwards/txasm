import { test } from "node:test";
import assert from "node:assert/strict";
import { runAdminIntent } from "../app/lib/form.server";
import { ValidationError } from "../app/lib/data-access/core";
import { boughtLine } from "../app/lib/registration-lines";
import { topIn } from "../app/lib/data-access/people-find";
import { leadingAction } from "../app/lib/page-action";
import { newlySeen } from "../app/components/code-scanner";
import { isSending } from "../app/components/intent-form";
import { joinMeta } from "../app/lib/format";
import { queryList } from "capsomer/behavior/admin-list";
import { isUndecided, notifyMessage } from "../app/lib/decision-words";

// A filter's count and its rows come from one predicate: "No Decision Yet (1)" lists exactly one abstract.
test("queryList counts and lists a decisions filter with the same rule, then pages", () => {
  const rows = [
    { id: "a", decision: null, status: "submitted" },
    { id: "b", decision: null, status: "withdrawn" },
    { id: "c", decision: null, status: "withdrawn" },
    { id: "d", decision: { released: true }, status: "accepted" },
  ];
  const list = (query: string, perPage = 20) =>
    queryList(rows, new URL(`http://x/?${query}`), {
      search: (r) => r.id,
      filters: [
        {
          key: "show",
          label: "Show",
          options: [
            { value: "all", label: "All Abstracts", test: () => true },
            { value: "undecided", label: "No Decision Yet", test: isUndecided },
          ],
        },
      ],
      sorts: { id: (r) => r.id },
      sort: { key: "id", dir: "asc" },
      perPage,
    });
  const undecided = list("show=undecided");
  assert.equal(undecided.counts.show.undecided, 1);
  assert.deepEqual(
    undecided.rows.map((r) => r.id),
    ["a"],
  );
  assert.equal(list("show=nonsense").state.filters.show, "all");
  assert.deepEqual(
    list("q=D").rows.map((r) => r.id),
    ["d"],
  );
  const second = list("page=2", 3);
  assert.deepEqual(
    second.rows.map((r) => r.id),
    ["d"],
  );
  assert.equal(second.pageCount, 2);
});

// Notify author again says what happened to the mail, with no promise about a future date.
test("notifyMessage tells emailed, email off and a failed send apart", () => {
  assert.equal(notifyMessage({ sent: true }), "The author was emailed the decision.");
  assert.match(notifyMessage({ sent: false, code: "not_configured" }), /email is off/);
  assert.match(notifyMessage({ sent: false, code: "send_failed" }), /failed \(send_failed\)/);
  assert.doesNotMatch(notifyMessage(null), /cutover/);
});

// A row's facts read "Jane Doe · Graduate · Poster" on every list, never "Jane Doe . Graduate".
test("a ticket held in front of the camera is read once, and again after it has been away", () => {
  const seen = new Map<string, number>();
  const read = (now: number) => newlySeen(seen, "T1", now);
  assert.equal(read(0), true);
  for (let now = 250; now <= 9000; now += 250) assert.equal(read(now), false, String(now));
  assert.equal(newlySeen(seen, "T2", 9000), true);
  assert.equal(read(13_000), true);
});

test("joinMeta joins with the middle dot and leaves out empty facts", () => {
  assert.equal(
    joinMeta(["Jane Doe", null, "Graduate", "", undefined, "Poster"]),
    "Jane Doe · Graduate · Poster",
  );
  assert.equal(joinMeta([null, false]), "");
});

// A form's button is disabled only while that form is sending: the same intent and the same row's ids.
test("isSending matches the intent and every hidden id, and nothing else", () => {
  const sent = new FormData();
  sent.set("intent", "remove");
  sent.set("feeId", "f-1");
  assert.equal(isSending(sent, "remove", { feeId: "f-1" }), true);
  assert.equal(isSending(sent, "remove", { feeId: "f-2" }), false);
  assert.equal(isSending(sent, "create"), false);
  assert.equal(isSending(undefined, "remove"), false);
});

// The admin actions' one dispatcher: the named handler runs, then the page reloads; anything else says why.
test("runAdminIntent runs the named handler, then redirects back", async () => {
  let ran = "";
  const result = await runAdminIntent("update", "/admin/back", {
    update: async () => void (ran = "update"),
    remove: async () => void (ran = "remove"),
  });
  assert.equal(ran, "update");
  assert.ok(result instanceof Response);
  assert.equal(result.status, 302);
  assert.equal(result.headers.get("Location"), "/admin/back");
});

test("runAdminIntent refuses an intent it has no handler for, inherited names included", async () => {
  for (const refused of [
    await runAdminIntent("drop", "/x", { update: async () => {} }),
    await runAdminIntent("toString", "/x", {}),
  ]) {
    const { data, init } = refused as unknown as { data: unknown; init: ResponseInit | null };
    assert.deepEqual(data, { error: "Unknown action." });
    assert.equal(init?.status, 400);
  }
});

test("runAdminIntent shows a refusal as the form's error and rethrows anything else", async () => {
  assert.deepEqual(
    await runAdminIntent("create", "/x", {
      create: async () => {
        throw new ValidationError("Name is required.");
      },
    }),
    { error: "Name is required." },
  );
  await assert.rejects(
    runAdminIntent("create", "/x", {
      create: async () => {
        throw new Error("database down");
      },
    }),
    /database down/,
  );
});

// What a registration bought reads the same in the admin lists as on the receipt: a count only when more than one.
test("boughtLine names the type, then each add-on, counting only repeats", () => {
  assert.equal(
    boughtLine({
      categoryLabel: "Student",
      items: [
        { label: "Banquet", quantity: 1 },
        { label: "Lunch", quantity: 2 },
      ],
    }),
    "Student, Banquet, 2 × Lunch",
  );
  assert.equal(boughtLine({ categoryLabel: "Faculty", items: [] }), "Faculty");
});

// A merged person resolves to the one they became, through a chain, and a loop stops instead of spinning.
test("topIn follows a merge chain and stops on a loop", () => {
  assert.equal(
    topIn(
      new Map([
        ["a", "b"],
        ["b", "c"],
      ]),
      "a",
    ),
    "c",
  );
  assert.equal(topIn(new Map([["a", null]]), "a"), "a");
  // a and b point at each other: the walk stops after MERGE_HOPS (20, even) steps, back where it began.
  assert.equal(
    topIn(
      new Map([
        ["a", "b"],
        ["b", "a"],
      ]),
      "a",
    ),
    "a",
  );
});

// The Sponsorship page's button is the link its Carrel text opens with; any other opening shows no button.
test("leadingAction lifts a first paragraph that is one link, and nothing else", () => {
  const lifted = leadingAction(
    '<p><a href="https://example.org/form" data-link="next">Sponsor Registration</a></p>\n<h2>Levels</h2>',
  );
  assert.deepEqual(lifted.action, {
    href: "https://example.org/form",
    label: "Sponsor Registration",
  });
  assert.equal(lifted.rest.trim(), "<h2>Levels</h2>");
  const prose = '<p>See <a href="/contact">Contact</a> first.</p>';
  assert.deepEqual(leadingAction(prose), { action: null, rest: prose });
});
