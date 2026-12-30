import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { ValidationError } from "../app/lib/data-access/core";
import { personIdForEmail } from "../app/lib/data-access/people-find";
import { getDb } from "../app/db/index.server";
import { openTestData } from "./d1";

// Addresses on a person's own record (migration 0065): added unverified with a one-time link whose token is stored
// only as a hash, confirmed only while signed in as the same person, never moved from another person, one preferred.
let mf: Miniflare;
let d1: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let env: Env;

before(async () => {
  ({ mf, da } = await openTestData());
  d1 = await mf.getD1Database("DB");
  env = { DB: d1 } as unknown as Env;
});

after(() => mf.dispose());

const ana = { id: "u-ana", email: "ana@example.org", name: "Ana Quill" };
const ben = { id: "u-ben", email: "ben@example.org", name: "Ben Marsh" };

const row = (email: string) =>
  d1
    .prepare("SELECT id, person_id, source, verified, preferred FROM person_email WHERE email = ?")
    .bind(email)
    .first<{
      id: string;
      person_id: string;
      source: string;
      verified: number;
      preferred: number;
    }>();

test("adding an address makes the person from the account, stores it unverified, and keeps only the token's hash", async () => {
  assert.equal(await da.people.addressesFor(ana), null);
  const { token, email } = await da.people.addAddress(ana, " Ana.Work@Example.org ");
  assert.equal(email, "ana.work@example.org");
  const own = await row("ana@example.org");
  assert.deepEqual([own?.source, own?.verified, own?.preferred], ["account", 1, 1]);
  const added = await row("ana.work@example.org");
  assert.deepEqual(
    [added?.source, added?.verified, added?.person_id],
    ["account", 0, own?.person_id],
  );
  const tokens = await d1.prepare("SELECT token_hash, expires_at FROM person_email_token").all<{
    token_hash: string;
    expires_at: number;
  }>();
  assert.equal(tokens.results.length, 1);
  assert.notEqual(tokens.results[0].token_hash, token);
  assert.ok(Math.abs(tokens.results[0].expires_at - Date.now() - 24 * 3600_000) < 60_000);
  // An unconfirmed address does not sign anyone in as a record of its own.
  const person = await da.people.addressesFor(ana);
  assert.equal(person?.addresses.length, 2);
});

test("the link confirms only for the same person, once, and not after it expires", async () => {
  const { token } = await da.people.addAddress(ana, "ana.home@example.org");
  await da.people.addAddress(ben, "ben.work@example.org");
  assert.equal(await da.people.confirmAddress(ben, token), "other-account");
  assert.equal(await da.people.confirmAddress(ana, "not-a-token"), "invalid");
  assert.equal(await da.people.confirmAddress(ana, token), "confirmed");
  assert.equal((await row("ana.home@example.org"))?.verified, 1);
  assert.equal(await da.people.confirmAddress(ana, token), "invalid");
  const second = await da.people.addAddress(ana, "ana.lab@example.org");
  await d1
    .prepare("UPDATE person_email_token SET expires_at = ?")
    .bind(Date.now() - 1000)
    .run();
  assert.equal(await da.people.confirmAddress(ana, second.token), "expired");
});

test("an address on another person is refused without saying whose, and nothing moves", async () => {
  const taken = await da.people.addAddress(ana, "ben.work@example.org").then(
    () => null,
    (e) => e,
  );
  const bad = await da.people.addAddress(ana, "no-at-sign").then(
    () => null,
    (e) => e,
  );
  assert.ok(taken instanceof ValidationError && bad instanceof ValidationError);
  assert.doesNotMatch(taken.message, /ben|another person/i);
  assert.notEqual(
    (await row("ben.work@example.org"))?.person_id,
    (await row("ana@example.org"))?.person_id,
  );
});

test("one preferred address; the sign-in address cannot be removed; removing the preferred one falls back", async () => {
  const home = await row("ana.home@example.org");
  const lab = await row("ana.lab@example.org");
  await assert.rejects(da.people.setPreferred(ana, lab!.id), /Confirm the address first/);
  await da.people.setPreferred(ana, home!.id);
  const list = await da.people.addressesFor(ana);
  assert.deepEqual(
    list?.addresses.filter((a) => a.preferred).map((a) => a.email),
    ["ana.home@example.org"],
  );
  const signIn = await row("ana@example.org");
  await assert.rejects(da.people.removeAddress(ana, signIn!.id), /cannot be removed/);
  await assert.rejects(
    da.people.removeAddress(ana, (await row("ben.work@example.org"))!.id),
    (error) => error instanceof ValidationError && /not on your record/.test(error.message),
  );
  await da.people.removeAddress(ana, home!.id);
  const after = await da.people.addressesFor(ana);
  assert.deepEqual(
    after?.addresses.filter((a) => a.preferred).map((a) => a.email),
    ["ana@example.org"],
  );
});

test("signing in with an imported contact address proves it", async () => {
  const personId = (await row("ana@example.org"))!.person_id;
  await d1
    .prepare(
      "INSERT INTO person_email (id, person_id, email, source, verified, created_at) VALUES ('pe-imp', ?, 'cy@example.org', 'imported', 0, 0)",
    )
    .bind(personId)
    .run();
  await d1
    .prepare(
      "INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES ('u-cy', 'Cy', 'cy@example.org', 1, 0, 0)",
    )
    .run();
  assert.equal(await personIdForEmail(getDb(env), "cy@example.org"), null);
  await da.people.proveSignInAddress("u-cy");
  assert.equal(await personIdForEmail(getDb(env), "cy@example.org"), personId);
  assert.equal((await row("cy@example.org"))?.source, "account");
});

test("an address typed on one record and never confirmed is not that person's: only its owner's sign-in settles it", async () => {
  // Ana types Cleo's address. Nothing was proved, so it finds no one and gives Ana no claim on Cleo's records.
  await da.people.addAddress(ana, "cleo@example.org");
  const claim = await row("cleo@example.org");
  assert.deepEqual([claim?.source, claim?.verified], ["account", 0]);
  assert.equal(await personIdForEmail(getDb(env), "cleo@example.org"), null);

  // Cleo signs in with it: the claim goes, and she is not turned away from having her own record.
  await d1
    .prepare(
      "INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES ('u-cleo', 'Cleo Vane', 'cleo@example.org', 1, 0, 0)",
    )
    .run();
  await da.people.proveSignInAddress("u-cleo");
  assert.equal(await row("cleo@example.org"), null);
  await da.people.addAddress(
    { id: "u-cleo", email: "cleo@example.org", name: "Cleo Vane" },
    "cleo.home@example.org",
  );
  const hers = await row("cleo@example.org");
  assert.notEqual(hers?.person_id, (await row("ana@example.org"))?.person_id);
  assert.equal(await personIdForEmail(getDb(env), "cleo@example.org"), hers?.person_id);
});

test("adding an address says apart that email is off and that a send failed", async () => {
  const { addressAction } = await import("../app/lib/account-addresses.server");
  const add = async (extra: Record<string, unknown>, email: string) => {
    const form = new FormData();
    form.set("intent", "address-add");
    form.set("email", email);
    const result = await addressAction(
      { DB: d1, BETTER_AUTH_URL: "https://txasm.test", ...extra } as unknown as Env,
      { id: "u-cy", email: "cy@example.org", name: "Cy Vale" },
      form,
    );
    return result?.addressResult;
  };

  const off = await add({}, "cy.one@example.org");
  assert.equal(off?.ok, true);
  assert.match(off?.message ?? "", /add it again once email is on/);
  assert.doesNotMatch(off?.message ?? "", /cutover/i);

  const failed = await add(
    {
      EMAIL_ENABLED: "1",
      EMAIL_FROM: "site@example.org",
      SEND_EMAIL: {
        send: async () => {
          throw new Error("the mail service refused it");
        },
      },
    },
    "cy.two@example.org",
  );
  assert.equal(failed?.ok, true);
  assert.match(failed?.message ?? "", /could not be sent/);
});
