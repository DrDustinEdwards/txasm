import { test } from "node:test";
import assert from "node:assert/strict";
import { countingLimiter } from "./rate-limiter";
import {
  EDITION,
  asRouteContext,
  db,
  refusal,
  request,
  setUpRouteHarness,
  workerEnv,
} from "./route-harness";

// The Payments page and its export, called as the Worker would: who may open them, what an admin sees that a chair does
// not, the CSV's formula guard and the "mark handled" action.
setUpRouteHarness();

const PATH = `/admin/editions/${EDITION}/payments`;
const params = { editionId: EDITION };

const load = async (who: string) => {
  const { loader } = await import("../app/routes/admin.editions.$editionId.payments");
  return loader({ request: request(PATH, who), params, context: asRouteContext() } as never);
};
const post = async (who: string, fields: Record<string, string>) => {
  const { action } = await import("../app/routes/admin.editions.$editionId.payments");
  return action({
    request: request(PATH, who, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: "http://localhost:5173",
      },
      body: new URLSearchParams(fields),
    }),
    params,
    context: asRouteContext(),
  } as never);
};

async function seed() {
  const reg = (await db
    .prepare("SELECT id, registered_by_id FROM registration WHERE edition_id = ?")
    .bind(EDITION)
    .first<{ id: string; registered_by_id: string }>())!;
  await db
    .prepare("UPDATE user SET name = ? WHERE id = ?")
    .bind('=HYPERLINK("http://evil.example")', reg.registered_by_id)
    .run();
  await db.batch([
    db
      .prepare(
        "INSERT INTO payment (id, edition_id, payer_id, provider, provider_order_id, provider_capture_id, amount_cents, currency, fee_cents, net_cents, status, created_at, updated_at) VALUES ('pay-r', ?, ?, 'paypal', 'O-R', 'CAP-R', 5000, 'usd', 200, 4800, 'completed', 1, 1)",
      )
      .bind(EDITION, reg.registered_by_id),
    db
      .prepare(
        "INSERT INTO payment_registration (payment_id, registration_id, amount_cents) VALUES ('pay-r', ?, 5000)",
      )
      .bind(reg.id),
    db.prepare(
      "INSERT INTO unmatched_payment_event (id, provider, provider_event_id, event_type, resource_id, amount_cents, currency, summary, received_at) VALUES ('um-1', 'paypal', 'WH-1', 'PAYMENT.CAPTURE.REFUNDED', 'R-1', 1000, 'usd', 'A refund for a capture this site has no record of', 1)",
    ),
  ]);
}

test("the payments page is for the meeting's organizers: a reader is refused, an admin sees the money and the unplaced events", async () => {
  await seed();
  const refused = await refusal(() => load("reader"));
  assert.equal(refused?.status, 403);
  const data = (await load("admin")) as unknown as {
    rows: Array<{ captureId: string | null; taken: { feeCents: number | null } | null }>;
    unmatched: Array<{ id: string }> | null;
    totals: Array<{ grossCents: number; feeCents: number; netCents: number }>;
  };
  assert.deepEqual(
    data.rows.map((row) => row.captureId),
    ["CAP-R"],
  );
  assert.deepEqual(
    data.unmatched?.map((event) => event.id),
    ["um-1"],
  );
  assert.equal(data.totals[0]?.grossCents, 5000);
  assert.equal(data.totals[0]?.feeCents, 200);
  assert.equal(data.totals[0]?.netCents, 4800);
});

test("the payments export guards a payer name that opens like a formula and carries fee and net", async () => {
  const { loader } = await import("../app/routes/admin.editions.$editionId.payments.export");
  const response = (await loader({
    request: request(`${PATH}/export`, "admin"),
    params,
    context: asRouteContext(),
  } as never)) as Response;
  const text = await response.text();
  assert.match(text, /'=HYPERLINK/);
  assert.doesNotMatch(text, /(^|,)=HYPERLINK/m);
  assert.match(text, /CAP-R/);
  assert.match(text, /2\.00/);
  assert.match(text, /48\.00/);
});

test("an admin marks an unplaced event handled; a reader cannot, and the first mark is kept", async () => {
  const refused = await refusal(() => post("reader", { intent: "handled", eventId: "um-1" }));
  assert.equal(refused?.status, 403);
  assert.equal(
    (
      await db
        .prepare("SELECT handled_at FROM unmatched_payment_event WHERE id = 'um-1'")
        .first<{ handled_at: number | null }>()
    )?.handled_at,
    null,
  );
  await post("admin", { intent: "handled", eventId: "um-1" });
  const first = await db
    .prepare("SELECT handled_at, handled_by_id FROM unmatched_payment_event WHERE id = 'um-1'")
    .first<{ handled_at: number | null; handled_by_id: string | null }>();
  assert.ok(first?.handled_at);
  assert.ok(first?.handled_by_id);
  await post("admin", { intent: "handled", eventId: "um-1" });
  const again = await db
    .prepare("SELECT handled_at FROM unmatched_payment_event WHERE id = 'um-1'")
    .first<{ handled_at: number }>();
  assert.equal(again?.handled_at, first?.handled_at);
});

test("marking an event or a dispute handled counts against its own rate bucket, not the registrations one", async () => {
  const { used, limiter } = countingLimiter();
  workerEnv.RATE_LIMITER = limiter;
  try {
    await post("admin", { intent: "handled", eventId: "um-1" });
    await post("admin", { intent: "case-handled", caseId: "none" });
    const keys = [...used.keys()];
    assert.ok(
      keys.some((key) => key.startsWith("payment-handled:")),
      keys.join(),
    );
    assert.ok(!keys.some((key) => key.startsWith("register:")), keys.join());
  } finally {
    delete workerEnv.RATE_LIMITER;
  }
});
