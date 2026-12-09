import { test } from "node:test";
import assert from "node:assert/strict";
import { runAdminIntent } from "../app/lib/form.server";
import { ValidationError } from "../app/lib/data-access/core";
import { boughtLine } from "../app/lib/registration-lines";
import { topIn } from "../app/lib/data-access/people-find";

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
  assert.deepEqual(await runAdminIntent("drop", "/x", { update: async () => {} }), {
    error: "Unknown action.",
  });
  assert.deepEqual(await runAdminIntent("toString", "/x", {}), { error: "Unknown action." });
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
