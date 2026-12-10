import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import {
  type Actor,
  getPaymentEvents,
  NotFoundError,
  ValidationError,
} from "../app/lib/data-access";
import {
  finishCheckout,
  handlePaymentWebhook,
  paymentProvider,
  startCheckout,
} from "../app/lib/payments/checkout.server";
import { openTestData } from "./d1";
import { countingLimiter } from "./rate-limiter";

// Online payment (migration 0051, app/lib/payments): the amount is summed on the server, a capture and a webhook
// each complete a payment and only the first changes anything, a webhook is believed only when PayPal verifies it,
// and a payment belongs to the account that started it. PayPal is a fake fetch that keeps orders in memory.
let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let events: ReturnType<typeof getPaymentEvents>;
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const mentor: Actor = { userId: "u-mentor", grants: [] } as Actor;
const other: Actor = { userId: "u-other", grants: [] } as Actor;
const EDITION = { id: "ed-open", slug: "spring-2027", name: "Sample meeting" };
const ORIGIN = "https://txasm.example";
const KEYS = {
  PAYPAL_CLIENT_ID: "client",
  PAYPAL_CLIENT_SECRET: "secret",
  PAYPAL_WEBHOOK_ID: "WH-1",
};
let fee = "";
let serial = 0;

// The fake PayPal. `calls` is every request it got; `signature` is what verify-webhook-signature answers.
interface Call {
  method: string;
  path: string;
  host: string;
  headers: Headers;
  body: string;
}
const paypal = {
  calls: [] as Call[],
  orders: new Map<string, { value: string; captureId: string; captured: boolean }>(),
  signature: "SUCCESS",
  declined: false,
  to(path: RegExp) {
    return this.calls.filter((call) => path.test(call.path));
  },
};

const order = (id: string, held: { value: string; captureId: string }) => ({
  id,
  status: "COMPLETED",
  purchase_units: [
    {
      payments: {
        captures: [
          {
            id: held.captureId,
            status: "COMPLETED",
            amount: { currency_code: "USD", value: held.value },
          },
        ],
      },
    },
  ],
});

const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  const call = {
    method: init?.method ?? "GET",
    path: url.pathname,
    host: url.host,
    headers: new Headers(init?.headers),
    body: typeof init?.body === "string" ? init.body : "",
  };
  paypal.calls.push(call);
  const id = call.path.split("/")[4] ?? "";
  if (call.path === "/v1/oauth2/token") {
    return Response.json({ access_token: "token-1", expires_in: 0 });
  }
  if (call.path === "/v2/checkout/orders") {
    const sent = JSON.parse(call.body);
    const orderId = `ORDER${++serial}`;
    paypal.orders.set(orderId, {
      value: sent.purchase_units[0].amount.value,
      captureId: `CAP${serial}`,
      captured: false,
    });
    return Response.json({
      id: orderId,
      status: "PAYER_ACTION_REQUIRED",
      links: [
        {
          rel: "payer-action",
          href: `https://www.sandbox.paypal.com/checkoutnow?token=${orderId}`,
        },
      ],
    });
  }
  const held = paypal.orders.get(id);
  if (call.path.endsWith("/capture") && held) {
    const issue = paypal.declined
      ? "INSTRUMENT_DECLINED"
      : held.captured
        ? "ORDER_ALREADY_CAPTURED"
        : null;
    if (issue) {
      return Response.json({ name: "UNPROCESSABLE_ENTITY", details: [{ issue }] }, { status: 422 });
    }
    held.captured = true;
    return Response.json(order(id, held), { status: 201 });
  }
  if (call.method === "GET" && held) return Response.json(order(id, held));
  if (call.path === "/v1/notifications/verify-webhook-signature") {
    return Response.json({ verification_status: paypal.signature });
  }
  return Response.json({ name: "RESOURCE_NOT_FOUND" }, { status: 404 });
}) as typeof fetch;

const provider = () => {
  const made = paymentProvider(KEYS as Env, fakeFetch);
  assert.ok(made);
  return made;
};

const SIGNED = {
  "paypal-auth-algo": "SHA256withRSA",
  "paypal-cert-url": "https://api.paypal.com/cert.pem",
  "paypal-transmission-id": "tx-1",
  "paypal-transmission-sig": "c2ln",
  "paypal-transmission-time": "2027-02-01T00:00:00Z",
};
const webhook = (event: unknown, headers: Record<string, string> = SIGNED) =>
  handlePaymentWebhook(
    events,
    provider(),
    "paypal",
    new Request(`${ORIGIN}/api/payments/paypal/webhook`, {
      method: "POST",
      headers,
      body: JSON.stringify(event),
    }),
  );
const captureCompleted = (orderId: string, value: string, captureId = "CAP-HOOK") => ({
  id: "WH-EVENT",
  event_type: "PAYMENT.CAPTURE.COMPLETED",
  resource: {
    id: captureId,
    status: "COMPLETED",
    amount: { currency_code: "USD", value },
    supplementary_data: { related_ids: { order_id: orderId } },
  },
});

let person = 0;
const register = (actor: Actor) =>
  da.registrations.register(actor, EDITION.id, {
    categoryId: fee,
    firstName: "Zed",
    lastName: "Quillfeather",
    email: `attendee${++person}@example.com`,
    photoOk: true,
    conductAgreed: true,
    refundPolicyAgreed: true,
  });

async function start(actor: Actor) {
  const started = await startCheckout(da, provider(), actor, EDITION, ORIGIN);
  assert.ok("url" in started, JSON.stringify(started));
  const sent = JSON.parse(paypal.to(/^\/v2\/checkout\/orders$/).at(-1)?.body ?? "{}");
  const context = sent.payment_source.paypal.experience_context;
  return {
    url: started.url,
    orderId: new URL(started.url).searchParams.get("token") ?? "",
    paymentId: new URL(context.return_url).searchParams.get("payment") ?? "",
    sent,
    context,
  };
}

const payment = (id: string) =>
  db.prepare("SELECT * FROM payment WHERE id = ?").bind(id).first<Record<string, unknown>>();
const registrations = async (actor: Actor) =>
  (await da.registrations.listMine(actor, EDITION.id)).filter((row) => row.status === "active");

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  events = getPaymentEvents({ DB: db } as unknown as Env);
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-admin', 'admin@example.com', 1, 1), ('u-mentor', 'mentor@example.com', 1, 1), ('u-other', 'other@example.com', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-open', 'spring-2027', 'Sample meeting', 'spring', 2027, 'registration_open', 1, 1)",
    ),
  ]);
  fee = (
    await da.registrationCategories.create(admin, EDITION.id, {
      kind: "attendance",
      label: "Student",
      amountCents: 4550,
    })
  ).id;
});

// Each test starts with nobody owing anything and a quiet PayPal.
beforeEach(async () => {
  await db.prepare("UPDATE registration SET status = 'canceled'").run();
  paypal.calls.length = 0;
  paypal.signature = "SUCCESS";
  paypal.declined = false;
});

after(() => mf.dispose());

test("without all three PayPal values there is no provider, and PAYPAL_ENV picks sandbox or live", async () => {
  assert.equal(paymentProvider({} as Env, fakeFetch), null);
  assert.equal(paymentProvider({ ...KEYS, PAYPAL_WEBHOOK_ID: " " } as Env, fakeFetch), null);
  assert.equal(
    paymentProvider({ ...KEYS, PAYPAL_CLIENT_SECRET: undefined } as Env, fakeFetch),
    null,
  );

  await register(mentor);
  await start(mentor);
  assert.ok(paypal.calls.every((call) => call.host === "api-m.sandbox.paypal.com"));

  paypal.calls.length = 0;
  const live = paymentProvider({ ...KEYS, PAYPAL_ENV: "live" } as Env, fakeFetch);
  await live?.capture("NOPE").catch(() => null);
  assert.ok(paypal.calls.length > 0);
  assert.ok(paypal.calls.every((call) => call.host === "api-m.paypal.com"));
});

test("the amount is the sum of the payer's unpaid registrations, worked out on the server", async () => {
  await register(mentor);
  await register(mentor);
  await register(other);
  const { url, paymentId, sent, context } = await start(mentor);

  assert.match(url, /^https:\/\/www\.sandbox\.paypal\.com\//);
  assert.equal(sent.intent, "CAPTURE");
  assert.deepEqual(sent.purchase_units[0].amount, { currency_code: "USD", value: "91.00" });
  assert.equal(sent.purchase_units[0].custom_id, paymentId);
  assert.equal(
    context.return_url,
    `${ORIGIN}/meetings/spring-2027/register/payment?payment=${paymentId}`,
  );
  assert.equal(context.cancel_url, `${context.return_url}&canceled=1`);
  const create = paypal.to(/^\/v2\/checkout\/orders$/)[0];
  assert.equal(create.headers.get("authorization"), "Bearer token-1");
  assert.equal(create.headers.get("paypal-request-id"), paymentId);
  assert.equal(
    paypal.to(/token$/)[0].headers.get("authorization"),
    `Basic ${btoa("client:secret")}`,
  );

  const row = await payment(paymentId);
  assert.equal(row?.amount_cents, 9100);
  assert.equal(row?.status, "created");
  assert.equal(row?.payer_id, "u-mentor");
  const lines = await db
    .prepare("SELECT count(*) AS n FROM payment_registration WHERE payment_id = ?")
    .bind(paymentId)
    .first<{ n: number }>();
  assert.equal(lines?.n, 2);
});

test("someone with nothing to pay cannot start a checkout, and PayPal is not asked", async () => {
  await register(mentor);
  await assert.rejects(startCheckout(da, provider(), other, EDITION, ORIGIN), ValidationError);
  assert.equal(paypal.to(/orders/).length, 0);
});

test("a capture marks each registration paid once; a repeat return and the webhook change nothing", async () => {
  await register(mentor);
  await register(mentor);
  const { paymentId, orderId } = await start(mentor);
  assert.equal(await finishCheckout(da, provider(), mentor, paymentId, false), "paid");

  const paid = await registrations(mentor);
  assert.equal(paid.length, 2);
  for (const row of paid) {
    assert.equal(row.paymentStatus, "paid");
    assert.equal(row.paymentMethod, "paypal");
    assert.equal(row.paymentRef, paypal.orders.get(orderId)?.captureId);
  }
  const first = await payment(paymentId);
  assert.equal(first?.status, "completed");

  // The payer reloads the return address: no second capture is asked for.
  assert.equal(await finishCheckout(da, provider(), mentor, paymentId, false), "paid");
  assert.equal(paypal.to(/\/capture$/).length, 1);

  // The webhook for the same capture arrives afterwards, with another capture id to show it is not applied.
  const response = await webhook(captureCompleted(orderId, "91.00", "CAP-LATE"));
  assert.equal(response.status, 204);
  assert.deepEqual(await payment(paymentId), first);
  const still = await registrations(mentor);
  assert.deepEqual(
    still.map((row) => [row.paymentRef, row.paidAt?.getTime()]),
    paid.map((row) => [row.paymentRef, row.paidAt?.getTime()]),
  );
});

test("a webhook that arrives first completes the payment, and the return then captures nothing", async () => {
  await register(mentor);
  const { paymentId, orderId } = await start(mentor);
  assert.equal((await webhook(captureCompleted(orderId, "45.50"))).status, 204);
  const [row] = await registrations(mentor);
  assert.equal(row.paymentStatus, "paid");
  assert.equal(row.paymentRef, "CAP-HOOK");

  // PayPal is sent the delivery's headers, the webhook id and the event as it arrived.
  const verify = JSON.parse(paypal.to(/verify-webhook-signature$/)[0].body);
  assert.equal(verify.webhook_id, "WH-1");
  assert.equal(verify.transmission_id, "tx-1");
  assert.equal(verify.webhook_event.event_type, "PAYMENT.CAPTURE.COMPLETED");

  assert.equal(await finishCheckout(da, provider(), mentor, paymentId, false), "paid");
  assert.equal(paypal.to(/\/capture$/).length, 0);
  assert.equal((await webhook(captureCompleted(orderId, "45.50", "CAP-AGAIN"))).status, 204);
  assert.equal((await registrations(mentor))[0].paymentRef, "CAP-HOOK");
});

test("a webhook is refused unless PayPal verifies its signature", async () => {
  await register(mentor);
  const { paymentId, orderId } = await start(mentor);

  paypal.signature = "FAILURE";
  assert.equal((await webhook(captureCompleted(orderId, "45.50"))).status, 400);
  // No signature headers at all: refused without asking PayPal.
  const asked = paypal.to(/verify-webhook-signature$/).length;
  assert.equal((await webhook(captureCompleted(orderId, "45.50"), {})).status, 400);
  assert.equal(paypal.to(/verify-webhook-signature$/).length, asked);
  assert.equal((await payment(paymentId))?.status, "created");
  assert.equal((await registrations(mentor))[0].paymentStatus, "unpaid");

  // A verified event for the wrong amount is not applied either.
  paypal.signature = "SUCCESS";
  assert.equal((await webhook(captureCompleted(orderId, "1.00"))).status, 204);
  assert.equal((await registrations(mentor))[0].paymentStatus, "unpaid");

  // The route answers only for the provider that is switched on.
  const request = new Request(`${ORIGIN}/api/payments/stripe/webhook`, { method: "POST" });
  assert.equal((await handlePaymentWebhook(events, provider(), "stripe", request)).status, 404);
  assert.equal((await handlePaymentWebhook(events, null, "paypal", request)).status, 404);
});

test("another account cannot capture, complete or cancel someone else's checkout", async () => {
  await register(mentor);
  const { paymentId } = await start(mentor);
  const capture = { captureId: "CAP-X", amountCents: 4550, currency: "usd" };
  await assert.rejects(finishCheckout(da, provider(), other, paymentId, false), NotFoundError);
  await assert.rejects(finishCheckout(da, provider(), other, paymentId, true), NotFoundError);
  await assert.rejects(da.payments.forCapture(other, paymentId), NotFoundError);
  await assert.rejects(da.payments.complete(other, paymentId, capture), NotFoundError);
  await assert.rejects(da.payments.markFailed(other, paymentId), NotFoundError);
  assert.equal(paypal.to(/\/capture$/).length, 0);
  assert.equal((await payment(paymentId))?.status, "created");
  assert.equal((await registrations(mentor))[0].paymentStatus, "unpaid");
});

test("an attempt that no longer matches what is owed is closed without taking money", async () => {
  await register(mentor);
  const old = await start(mentor);
  // A newer attempt replaces the first.
  await register(mentor);
  const current = await start(mentor);
  assert.equal(await finishCheckout(da, provider(), mentor, old.paymentId, false), "stale");

  // An organizer records one of them by hand before the payer comes back.
  const [one] = await registrations(mentor);
  await da.registrations.markPaid(admin, one.id, { method: "check", ref: "1042" });
  assert.equal(await finishCheckout(da, provider(), mentor, current.paymentId, false), "stale");
  assert.equal(paypal.to(/\/capture$/).length, 0);
  assert.equal((await payment(current.paymentId))?.status, "failed");

  // What is left is paid with a fresh attempt for the smaller amount.
  const next = await start(mentor);
  assert.equal(next.sent.purchase_units[0].amount.value, "45.50");
  assert.equal(await finishCheckout(da, provider(), mentor, next.paymentId, false), "paid");
  const rows = await registrations(mentor);
  assert.deepEqual(rows.map((row) => row.paymentMethod).sort(), ["check", "paypal"]);
});

test("a canceled or declined checkout leaves the registrations unpaid", async () => {
  await register(mentor);
  const canceled = await start(mentor);
  assert.equal(await finishCheckout(da, provider(), mentor, canceled.paymentId, true), "canceled");
  assert.equal((await payment(canceled.paymentId))?.status, "failed");

  const declined = await start(mentor);
  paypal.declined = true;
  assert.equal(await finishCheckout(da, provider(), mentor, declined.paymentId, false), "failed");
  assert.equal((await payment(declined.paymentId))?.status, "failed");
  assert.equal((await registrations(mentor))[0].paymentStatus, "unpaid");
});

test("a capture PayPal already made is read back instead of failing", async () => {
  await register(mentor);
  const { paymentId, orderId } = await start(mentor);
  const held = paypal.orders.get(orderId);
  assert.ok(held);
  held.captured = true;
  assert.equal(await finishCheckout(da, provider(), mentor, paymentId, false), "paid");
  assert.equal((await registrations(mentor))[0].paymentRef, held.captureId);
});

test("a full refund marks the payment and its registrations refunded; a part refund changes nothing", async () => {
  await register(mentor);
  await register(mentor);
  const { paymentId, orderId } = await start(mentor);
  await finishCheckout(da, provider(), mentor, paymentId, false);
  const captureId = paypal.orders.get(orderId)?.captureId;
  const refund = (value: string) => ({
    event_type: "PAYMENT.CAPTURE.REFUNDED",
    resource: {
      id: "REFUND-1",
      amount: { currency_code: "USD", value },
      seller_payable_breakdown: { total_refunded_amount: { currency_code: "USD", value } },
      links: [{ rel: "up", href: `https://api-m.paypal.com/v2/payments/captures/${captureId}` }],
    },
  });

  assert.equal((await webhook(refund("45.50"))).status, 204);
  assert.equal((await payment(paymentId))?.status, "completed");
  assert.ok((await registrations(mentor)).every((row) => row.paymentStatus === "paid"));

  assert.equal((await webhook(refund("91.00"))).status, 204);
  assert.equal((await payment(paymentId))?.status, "refunded");
  assert.ok((await registrations(mentor)).every((row) => row.paymentStatus === "refunded"));
  assert.equal((await webhook(refund("91.00"))).status, 204);
});

test("a payment for a registration canceled meanwhile completes, is not marked paid, and shows refund due", async () => {
  const { id } = await register(mentor);
  const { orderId } = await start(mentor);
  await da.registrations.setStatus(admin, id, "canceled");

  const done = await events.completed("paypal", orderId, {
    captureId: "CAP-ORPHAN",
    amountCents: 4550,
    currency: "usd",
  });
  assert.equal(done.outcome, "orphan");
  assert.equal((await payment(done.paymentId))?.status, "completed");
  const row = (await da.registrations.listForEdition(admin, EDITION.id)).find((r) => r.id === id);
  assert.equal(row?.status, "canceled");
  assert.equal(row?.paymentStatus, "unpaid");
  assert.equal(row?.refundDue, true);

  // A second delivery changes nothing.
  assert.equal(
    (
      await events.completed("paypal", orderId, {
        captureId: "CAP-2",
        amountCents: 4550,
        currency: "usd",
      })
    ).outcome,
    "already",
  );
});

test("a registration an organizer canceled after payment shows refund due; an ordinary cancel does not", async () => {
  const paid = await register(mentor);
  await da.registrations.markPaid(admin, paid.id, { method: "check", ref: "chk-9" });
  await da.registrations.setStatus(admin, paid.id, "canceled");
  const plain = await register(mentor);
  await da.registrations.setStatus(admin, plain.id, "canceled");
  const rows = await da.registrations.listForEdition(admin, EDITION.id);
  assert.equal(rows.find((r) => r.id === paid.id)?.refundDue, true);
  assert.equal(rows.find((r) => r.id === plain.id)?.refundDue, false);
});

test("the rate helper stops an account after its limit and lets an unreachable counter through", async () => {
  const { overLimit } = await import("../app/lib/rate-limits.server");
  const { limiter: RATE_LIMITER } = countingLimiter();
  const env = { RATE_LIMITER };
  const rules = [{ limit: 2, windowSeconds: 60 }];
  assert.deepEqual(
    [
      await overLimit(env, "pay:u-1", rules),
      await overLimit(env, "pay:u-1", rules),
      await overLimit(env, "pay:u-1", rules),
      await overLimit(env, "pay:u-2", rules),
    ],
    [false, false, true, false],
  );
  assert.equal(
    await overLimit({ RATE_LIMITER: undefined } as unknown as Env, "pay:u-1", rules),
    false,
  );
});

// A PayPal that cannot be reached. `failing` decides per request; everything else goes to the fake PayPal.
const unreachable =
  (failing: (path: string) => unknown) => async (input: RequestInfo | URL, init?: RequestInit) => {
    const failure = failing(new URL(String(input)).pathname);
    if (failure === "body") {
      await fakeFetch(input, init);
      return {
        ok: true,
        status: 201,
        text: () => Promise.reject(new Error("socket reset")),
      } as unknown as Response;
    }
    if (failure) throw failure;
    return fakeFetch(input, init);
  };
const providerWith = (failing: (path: string) => unknown) => {
  const made = paymentProvider(KEYS as Env, unreachable(failing) as typeof fetch);
  assert.ok(made);
  return made;
};
const timeout = () => new DOMException("The operation timed out", "TimeoutError");

test("every PayPal request carries a timeout signal", async () => {
  await register(mentor);
  await start(mentor);
  const seen: unknown[] = [];
  const spy = (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push(init?.signal);
    return fakeFetch(input, init);
  }) as typeof fetch;
  const made = paymentProvider(KEYS as Env, spy);
  await made?.capture("NOPE").catch(() => null);
  assert.ok(seen.length >= 2);
  assert.ok(seen.every((signal) => signal instanceof AbortSignal));
});

test("a checkout PayPal cannot be reached for says nothing was charged and leaves no open attempt to pay", async () => {
  await register(mentor);
  const started = await startCheckout(
    da,
    providerWith((path) => path === "/v2/checkout/orders" && new TypeError("fetch failed")),
    mentor,
    EDITION,
    ORIGIN,
  );
  assert.ok("error" in started);
  assert.match(started.error, /Nothing was charged/);
  const timedOut = await startCheckout(
    da,
    providerWith(() => timeout()),
    mentor,
    EDITION,
    ORIGIN,
  );
  assert.ok("error" in timedOut);
});

test("a capture whose answer is lost, late or unreadable stays pending and is never failed", async () => {
  for (const failure of [new TypeError("fetch failed"), timeout(), "body"]) {
    await db.prepare("UPDATE registration SET status = 'canceled'").run();
    await register(mentor);
    const { paymentId } = await start(mentor);
    const outcome = await finishCheckout(
      da,
      providerWith((path) => path.endsWith("/capture") && failure),
      mentor,
      paymentId,
      false,
    );
    assert.equal(outcome, "pending", String(failure));
    assert.notEqual((await payment(paymentId))?.status, "failed");
    assert.equal((await registrations(mentor)).length, 1);
  }
});

test("a token request that fails during a capture leaves the attempt pending", async () => {
  await register(mentor);
  const { paymentId } = await start(mentor);
  const outcome = await finishCheckout(
    da,
    providerWith((path) => path === "/v1/oauth2/token" && timeout()),
    mentor,
    paymentId,
    false,
  );
  assert.equal(outcome, "pending");
});

test("a pending capture is completed later by the webhook", async () => {
  await register(mentor);
  const { paymentId, orderId } = await start(mentor);
  const lost = await finishCheckout(
    da,
    providerWith((path) => path.endsWith("/capture") && new TypeError("fetch failed")),
    mentor,
    paymentId,
    false,
  );
  assert.equal(lost, "pending");
  assert.equal((await webhook(captureCompleted(orderId, "45.50"))).status, 204);
  assert.equal((await payment(paymentId))?.status, "completed");
});

// Two attempts for the same registration (the first was closed when the second began) can both be captured: the
// second money to land is a duplicate, whichever order PayPal reports them in.
for (const [name, order] of [
  ["the first attempt's capture lands first", [0, 1]],
  ["the second attempt's capture lands first", [1, 0]],
] as const) {
  test(`two attempts both captured: ${name}; the later one is a duplicate with a refund due`, async () => {
    const registered = await register(mentor);
    const attempts = [await start(mentor), await start(mentor)];
    const tag = order.join("");
    const cap = (i: number) => `CAP-DUP-${tag}-${i}`;
    const hooks = attempts.map((a, i) => captureCompleted(a.orderId, "45.50", cap(i)));
    for (const index of order) assert.equal((await webhook(hooks[index])).status, 204);

    const [winner, loser] = order;
    assert.equal((await payment(attempts[winner].paymentId))?.status, "completed");
    const dup = await payment(attempts[loser].paymentId);
    assert.equal(dup?.status, "duplicate");
    assert.equal(dup?.provider_capture_id, cap(loser));
    // The registration stays paid by the first capture, once.
    const [row] = await registrations(mentor);
    assert.equal(row.paymentRef, cap(winner));
    assert.equal(row.paymentStatus, "paid");
    // The organizers' list says so, and a repeat of the webhook changes nothing.
    const listed = await da.registrations.listForEdition(admin, EDITION.id);
    assert.equal(listed.find((r) => r.id === registered.id)?.paidTwice, true);
    assert.equal((await webhook(hooks[loser])).status, 204);
    assert.equal((await payment(attempts[loser].paymentId))?.status, "duplicate");
    // The payer's own return for the duplicate shows paid and takes nothing more.
    const captures = paypal.to(/\/capture$/).length;
    assert.equal(
      await finishCheckout(da, provider(), mentor, attempts[loser].paymentId, false),
      "paid",
    );
    assert.equal(paypal.to(/\/capture$/).length, captures);
    // Refunding the duplicate in PayPal closes it and leaves the paid registration alone.
    assert.equal(await events.refunded("paypal", cap(loser), 4550), "refunded");
    assert.equal((await payment(attempts[loser].paymentId))?.status, "refunded");
    assert.equal((await registrations(mentor))[0].paymentStatus, "paid");
    const after = await da.registrations.listForEdition(admin, EDITION.id);
    assert.equal(after.find((r) => r.id === registered.id)?.paidTwice, false);
  });
}

test("a registration an organizer recorded by hand while a checkout was open makes the capture a duplicate", async () => {
  const registered = await register(mentor);
  const attempt = await start(mentor);
  await da.registrations.markPaid(admin, registered.id, { method: "check", ref: "1043" });
  assert.equal(
    (await webhook(captureCompleted(attempt.orderId, "45.50", "CAP-LATE-1"))).status,
    204,
  );
  assert.equal((await payment(attempt.paymentId))?.status, "duplicate");
  assert.equal((await registrations(mentor))[0].paymentMethod, "check");
});

test("a second checkout is refused while an earlier capture's answer is unknown, and allowed an hour later", async () => {
  await register(mentor);
  const first = await start(mentor);
  await finishCheckout(
    da,
    providerWith((path) => path.endsWith("/capture") && timeout()),
    mentor,
    first.paymentId,
    false,
  );
  const orders = paypal.to(/^\/v2\/checkout\/orders$/).length;
  await assert.rejects(
    startCheckout(da, provider(), mentor, EDITION, ORIGIN),
    (error: Error) =>
      error instanceof ValidationError && /still being confirmed/.test(error.message),
  );
  assert.equal(paypal.to(/^\/v2\/checkout\/orders$/).length, orders);
  // An hour on, the payer may try again, and the old attempt is closed.
  await db
    .prepare("UPDATE payment SET updated_at = updated_at - 7200000 WHERE id = ?")
    .bind(first.paymentId)
    .run();
  const next = await start(mentor);
  assert.equal((await payment(first.paymentId))?.status, "failed");
  // The webhook finishing the first one would now be a duplicate of the second only if both paid; here only one does.
  assert.equal(await finishCheckout(da, provider(), mentor, next.paymentId, false), "paid");
});

test("a webhook whose verification call cannot reach PayPal is a 500, so PayPal sends it again", async () => {
  const made = providerWith((path) => path.includes("verify-webhook-signature") && timeout());
  await assert.rejects(
    handlePaymentWebhook(
      events,
      made,
      "paypal",
      new Request(`${ORIGIN}/api/payments/paypal/webhook`, {
        method: "POST",
        headers: SIGNED,
        body: JSON.stringify(captureCompleted("X", "1.00")),
      }),
    ),
    { name: "PaymentProviderError" },
  );
});

test("a link that says payment=paid shows the notice only when one of the payer's registrations is paid", async () => {
  const { paymentNoticeFor } = await import("../app/lib/payments/checkout.server");
  assert.equal(paymentNoticeFor("paid", []), null);
  assert.equal(paymentNoticeFor("paid", [{ paymentStatus: "unpaid" }]), null);
  assert.equal(
    paymentNoticeFor("paid", [{ paymentStatus: "unpaid" }, { paymentStatus: "paid" }]),
    "paid",
  );
  // The other words claim no money: nothing was charged, or someone will look.
  assert.equal(paymentNoticeFor("canceled", []), "canceled");
  assert.equal(paymentNoticeFor("failed", [{ paymentStatus: "unpaid" }]), "failed");
  assert.equal(paymentNoticeFor("stale", []), "stale");
  assert.equal(paymentNoticeFor("nonsense", [{ paymentStatus: "paid" }]), null);
  assert.equal(paymentNoticeFor(null, [{ paymentStatus: "paid" }]), null);
});
