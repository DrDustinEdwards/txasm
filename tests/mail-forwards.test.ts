import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import {
  type Actor,
  AlreadyExistsError,
  ForbiddenError,
  ValidationError,
} from "../app/lib/data-access";
import { handleMail } from "../workers/mail";
import { openTestData } from "./d1";

// Email forwards: who keeps the list, which inboxes an address reaches (the officers' address follows the Branch
// Officers page), and what the mail handler does with a message.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let db: D1Database;
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const visitor: Actor = { userId: "u-visitor", grants: [] } as Actor;

before(async () => {
  ({ mf, da } = await openTestData());
  db = (await mf.getD1Database("DB")) as unknown as D1Database;
  const officer = (name: string, email: string | undefined, sortOrder: number) =>
    da.branchOfficers.create(admin, {
      section: "officer",
      role: "Officer",
      name,
      email,
      sortOrder,
    });
  await officer("Ada", "ada@school.test", 1);
  await officer("Ben", "ben@school.test", 2);
  await officer("Cy", undefined, 3);
  await officer("Eve", "officers@txasm.org", 4);
  await da.branchOfficers.create(admin, {
    section: "board",
    name: "Dee",
    email: "dee@school.test",
    sortOrder: 1,
  });
});
after(() => mf.dispose());

test("only an admin keeps the list, and a bad address or inbox is refused", async () => {
  await assert.rejects(da.mailForwards.list(visitor), ForbiddenError);
  await assert.rejects(
    da.mailForwards.add(visitor, { address: "admin", destination: "a@b.test" }),
    ForbiddenError,
  );
  await assert.rejects(
    da.mailForwards.add(admin, { address: "two words", destination: "a@b.test" }),
    ValidationError,
  );
  await assert.rejects(
    da.mailForwards.add(admin, { address: "admin", destination: "not an email" }),
    ValidationError,
  );
  // An address is a bare name or a name at this site, and forwards somewhere else.
  for (const address of ["a@b@c", "info@other.com", "info@txasm.org@other.com"]) {
    await assert.rejects(
      da.mailForwards.add(admin, { address, destination: "a@b.test" }),
      ValidationError,
      address,
    );
  }
  await assert.rejects(
    da.mailForwards.add(admin, { address: "admin", destination: "loop@TXASM.org" }),
    ValidationError,
  );
});

test("an address reaches each of its inboxes once, whatever case the message used", async () => {
  await da.mailForwards.add(admin, { address: "Admin@txasm.org", destination: "one@inbox.test" });
  await da.mailForwards.add(admin, { address: "admin", destination: "Two@Inbox.test" });
  await assert.rejects(
    da.mailForwards.add(admin, { address: "admin", destination: "ONE@inbox.test" }),
    { name: "AlreadyExistsError", message: "This address already forwards to that inbox." },
  );
  assert.deepEqual((await da.mailForwards.inboxesFor("ADMIN@txasm.test")).sort(), [
    "one@inbox.test",
    "two@inbox.test",
  ]);
  assert.deepEqual(await da.mailForwards.inboxesFor("nobody@txasm.test"), []);
});

test("the officers' address follows the Branch Officers page and leaves the board out", async () => {
  await da.mailForwards.add(admin, { address: "officers" });
  await da.mailForwards.add(admin, { address: "officers", destination: "ada@school.test" });
  await assert.rejects(da.mailForwards.add(admin, { address: "officers" }), AlreadyExistsError);
  // The migrations seed the real officers, so the page holds more than the three made here.
  const reached = await da.mailForwards.inboxesFor("officers@txasm.test");
  assert.equal(reached.filter((inbox) => inbox === "ada@school.test").length, 1);
  assert.ok(reached.includes("ben@school.test"));
  assert.ok(!reached.includes("dee@school.test"));
  assert.ok(!reached.includes("officers@txasm.org"), "the address would forward to itself");
  const { rows, officers } = await da.mailForwards.list(admin);
  assert.deepEqual([...officers].sort(), [...reached].sort());
  const row = rows.find((r) => r.address === "officers" && r.destination === "ada@school.test");
  assert.ok(row);
  await da.mailForwards.remove(admin, row.id);
  await assert.rejects(da.mailForwards.remove(visitor, row.id), ForbiddenError);
});

test("the mail handler forwards to every inbox, refuses an unknown address and fails only when all fail", async () => {
  const env = { DB: db } as unknown as Env;
  const message = (to: string, failing: string[] = []) => {
    const state = { sent: [] as string[], rejected: null as string | null };
    return {
      state,
      to,
      forward: async (inbox: string) => {
        if (failing.includes(inbox)) throw new Error("destination address not verified");
        state.sent.push(inbox);
      },
      setReject: (reason: string) => {
        state.rejected = reason;
      },
    };
  };

  const all = message("admin@txasm.test");
  await handleMail(all, env);
  assert.deepEqual(all.state.sent.sort(), ["one@inbox.test", "two@inbox.test"]);
  assert.equal(all.state.rejected, null);

  const unknown = message("nobody@txasm.test");
  await handleMail(unknown, env);
  assert.deepEqual(unknown.state.sent, []);
  assert.ok(unknown.state.rejected);

  const some = message("admin@txasm.test", ["one@inbox.test"]);
  await handleMail(some, env);
  assert.deepEqual(some.state.sent, ["two@inbox.test"]);

  const none = message("admin@txasm.test", ["one@inbox.test", "two@inbox.test"]);
  await assert.rejects(handleMail(none, env), /could not be forwarded to any inbox/);
});

test("the same inbox added twice at once is one row, and the second is told so", async () => {
  const add = () => da.mailForwards.add(admin, { address: "twice", destination: "t@inbox.test" });
  const done = await Promise.allSettled([add(), add()]);
  const refused = done.filter((r) => r.status === "rejected");
  assert.equal(refused.length, 1);
  assert.ok(refused[0].reason instanceof AlreadyExistsError, String(refused[0].reason));
});
