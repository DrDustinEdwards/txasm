import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { type Actor, type DataAccess, getDataAccess } from "../app/lib/data-access";
import { registrationRow } from "./d1";
import {
  asRouteContext,
  db,
  EDITION,
  request,
  setUpRouteHarness,
  workerEnv,
} from "./route-harness";

// What the registrant is mailed when an organizer records something on their registration: the amount recorded, a
// refund, a cancellation and a restore, each once.
setUpRouteHarness();
let da: DataAccess;
let id = "";
let serial = 0;
const admin: Actor = { userId: "admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const sent: { to: string; subject: string; text: string }[] = [];

const act = async (intent: string, fields: Record<string, string> = {}) => {
  const { registrationAction } = await import("../app/lib/registration-actions.server");
  return registrationAction({
    request: request(`/admin/editions/${EDITION}/registrations/${id}`, "admin", {
      method: "POST",
      body: new URLSearchParams({ registrationId: id, intent, ...fields }),
    }),
    context: asRouteContext(),
    params: { editionId: EDITION },
  });
};
const subjects = () => sent.map((mail) => mail.subject);

beforeEach(async () => {
  Object.assign(workerEnv, {
    EMAIL_ENABLED: "true",
    EMAIL_FROM: "no-reply@example.org",
    SEND_EMAIL: { send: async (mail: (typeof sent)[number]) => void sent.push(mail) },
  });
  da = getDataAccess(workerEnv as unknown as Env);
  const fee = await da.registrationCategories.create(admin, EDITION, {
    kind: "attendance",
    label: `Fee ${++serial}`,
    amountCents: 5000,
  });
  const reader = await db
    .prepare("SELECT id FROM user WHERE email = 'reader@example.com'")
    .first<{ id: string }>();
  const registrant = { userId: reader!.id, grants: [] } as Actor;
  id = (
    await da.registrations.register(registrant, EDITION, {
      categoryId: fee.id,
      firstName: "Pat",
      lastName: "Lee",
      email: `pat${serial}@example.com`,
      badgeName: null,
      dietary: null,
      photoOk: false,
      addons: {},
    })
  ).id;
  sent.length = 0;
});

test("a payment mail states what was recorded, not the whole fee", async () => {
  await act("paid", { method: "check", ref: "1" });
  assert.match(sent[0].text, /A payment of \$50\.00 was recorded/);
  // The total goes up after the first payment, so only the difference is still owed.
  await db
    .prepare("UPDATE registration SET total_cents = 8000, balance_cents = 3000 WHERE id = ?")
    .bind(id)
    .run();
  await db
    .prepare(
      "INSERT INTO registration_entry (id, registration_id, edition_id, kind, amount_cents, currency, created_at) VALUES (?, ?, ?, 'adjustment', 3000, 'usd', ?)",
    )
    .bind(`adj-${id}`, id, EDITION, Date.now())
    .run();
  assert.deepEqual(await act("paid", { method: "check", ref: "2" }), { ok: "Saved." });
  assert.match(sent[1].text, /A payment of \$30\.00 was recorded/);
});

test("recording a payment when nothing is owed mails no one", async () => {
  await act("paid", { method: "check", ref: "1" });
  await act("paid", { method: "check", ref: "1" });
  assert.deepEqual(subjects(), ["Payment recorded for CSV meeting"]);
});

test("a refund mails its amount, whether recorded in part or as the whole", async () => {
  await act("paid", { method: "check", ref: "1" });
  sent.length = 0;
  assert.deepEqual(await act("refundReturned", { amount: "20.00" }), { ok: "Saved." });
  assert.deepEqual(await act("refunded"), { ok: "Saved." });
  assert.deepEqual(
    sent.map((mail) => [mail.to, mail.text.match(/refund of (\S+) was recorded/)?.[1]]),
    [
      ["reader@example.com", "$20.00"],
      ["reader@example.com", "$30.00"],
    ],
  );
  // A refused refund mails no one.
  assert.ok("error" in (await act("refundReturned", { amount: "20.00" })));
  assert.equal(sent.length, 2);
});

test("cancel and restore each mail once, and a restore states what is owed", async () => {
  await act("cancel");
  await act("cancel");
  await act("restore");
  await act("restore");
  assert.deepEqual(subjects(), [
    "Registration canceled for CSV meeting",
    "Registration restored for CSV meeting",
  ]);
  assert.match(sent[1].text, /Balance due: \$50\.00\./);
  assert.match(sent[1].text, /\/meetings\/csv-2027\/register/);
  assert.equal((await registrationRow(db, id))?.status, "active");
});

test("waiving a fee and marking a payment not paid mail no one", async () => {
  await act("waived");
  await act("unpaid");
  assert.deepEqual(sent, []);
});
