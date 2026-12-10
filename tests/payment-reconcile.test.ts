import { test } from "node:test";
import assert from "node:assert/strict";
import {
  finishCheckout,
  paymentProvider,
  reconcileOpenPayments,
  startCheckout,
} from "../app/lib/payments/checkout.server";
import {
  mentor,
  other,
  EDITION,
  ORIGIN,
  KEYS,
  paypal,
  fakeFetch,
  provider,
  webhook,
  captureCompleted,
  register,
  start,
  payment,
  registrations,
  providerWith,
  timeout,
  paymentWorld,
  da,
  db,
  events,
} from "./payment-world";

// What stands behind the webhook (docs/payments.md): before a new checkout, on the approval webhook and on a schedule,
// the site asks PayPal where every attempt that has not ended stands. No clock decides.
paymentWorld();

test("Pay after a capture whose answer was lost: PayPal took the money, so it is recorded and no second order opens", async () => {
  await register(mentor);
  const first = await start(mentor);
  // The capture reached PayPal; only its answer was lost.
  await finishCheckout(
    da,
    providerWith((path) => path.endsWith("/capture") && "body"),
    mentor,
    first.paymentId,
    false,
  );
  assert.equal((await payment(first.paymentId))?.status, "pending");
  const orders = paypal.to(/^\/v2\/checkout\/orders$/).length;
  const again = await startCheckout(da, events, provider(), mentor, EDITION, ORIGIN);
  assert.deepEqual(again, { settled: "paid" });
  assert.equal(paypal.to(/^\/v2\/checkout\/orders$/).length, orders);
  assert.equal((await payment(first.paymentId))?.status, "completed");
  assert.equal((await registrations(mentor))[0].paymentStatus, "paid");
});

test("Pay while PayPal cannot be asked about an earlier attempt opens nothing", async () => {
  await register(mentor);
  const first = await start(mentor);
  const orders = paypal.to(/^\/v2\/checkout\/orders$/).length;
  const again = await startCheckout(
    da,
    events,
    providerWith((path) => path.includes(first.orderId) && timeout()),
    mentor,
    EDITION,
    ORIGIN,
  );
  assert.ok("error" in again);
  assert.match(again.error, /check your earlier payment/);
  assert.equal(paypal.to(/^\/v2\/checkout\/orders$/).length, orders);
  assert.equal((await payment(first.paymentId))?.status, "created");
});

test("Pay twice before approving goes back to the same PayPal order; a changed total opens a new one", async () => {
  await register(mentor);
  const first = await start(mentor);
  const orders = paypal.to(/^\/v2\/checkout\/orders$/).length;
  const again = await startCheckout(da, events, provider(), mentor, EDITION, ORIGIN);
  assert.ok("url" in again);
  assert.equal(new URL(again.url).searchParams.get("token"), first.orderId);
  assert.equal(paypal.to(/^\/v2\/checkout\/orders$/).length, orders);
  // A second registration changes what is owed: the old order is closed and a new one is for both.
  await register(mentor);
  const next = await start(mentor);
  assert.notEqual(next.orderId, first.orderId);
  assert.equal(next.sent.purchase_units[0].amount.value, "91.00");
  assert.equal((await payment(first.paymentId))?.status, "failed");
});

test("Pay after approving and closing the tab takes the approved payment instead of opening another", async () => {
  await register(mentor);
  const first = await start(mentor);
  paypal.orders.get(first.orderId)!.approved = true;
  const again = await startCheckout(da, events, provider(), mentor, EDITION, ORIGIN);
  assert.deepEqual(again, { settled: "paid" });
  assert.equal((await payment(first.paymentId))?.status, "completed");
});

test("a capture PayPal holds for review blocks a new checkout until PayPal settles it", async () => {
  await register(mentor);
  const first = await start(mentor);
  assert.equal(
    (
      await webhook({
        event_type: "PAYMENT.CAPTURE.PENDING",
        resource: {
          id: "CAP-HELD",
          supplementary_data: { related_ids: { order_id: first.orderId } },
        },
      })
    ).status,
    204,
  );
  assert.equal((await payment(first.paymentId))?.status, "pending");
  // While PayPal cannot be asked, nothing new opens.
  const again = await startCheckout(
    da,
    events,
    providerWith((path) => path.includes(first.orderId) && timeout()),
    mentor,
    EDITION,
    ORIGIN,
  );
  assert.ok("error" in again);
  // Denied in the end: the attempt closes and the payer may pay again.
  await webhook({
    event_type: "PAYMENT.CAPTURE.DENIED",
    resource: { id: "CAP-HELD", supplementary_data: { related_ids: { order_id: first.orderId } } },
  });
  assert.equal((await payment(first.paymentId))?.status, "failed");
});

test("the approval webhook takes the money without the payer coming back, once, and only for what is still owed", async () => {
  const registered = await register(mentor);
  const first = await start(mentor);
  paypal.orders.get(first.orderId)!.approved = true;
  const approved = { event_type: "CHECKOUT.ORDER.APPROVED", resource: { id: first.orderId } };
  assert.equal((await webhook(approved)).status, 204);
  assert.equal((await payment(first.paymentId))?.status, "completed");
  assert.equal((await registrations(mentor))[0].paymentStatus, "paid");
  const captures = paypal.to(/\/capture$/).length;
  assert.equal((await webhook(approved)).status, 204);
  assert.equal(paypal.to(/\/capture$/).length, captures);
  // The payer's own return then shows paid and captures nothing.
  assert.equal(await finishCheckout(da, provider(), mentor, first.paymentId, false), "paid");
  assert.equal(paypal.to(/\/capture$/).length, captures);

  // Approved, but the registration was canceled meanwhile: nothing is taken.
  await db
    .prepare("UPDATE registration SET status = 'canceled' WHERE id = ?")
    .bind(registered.id)
    .run();
  await register(mentor);
  const second = await start(mentor);
  paypal.orders.get(second.orderId)!.approved = true;
  await db.prepare("UPDATE registration SET status = 'canceled'").run();
  await webhook({ event_type: "CHECKOUT.ORDER.APPROVED", resource: { id: second.orderId } });
  assert.equal(paypal.to(/\/capture$/).length, captures);
  assert.equal((await payment(second.paymentId))?.status, "failed");
});

test("the scheduled check settles what no webhook reported, closes what PayPal dropped, and leaves the rest", async () => {
  // Taken at PayPal, answer lost, webhook never came.
  await register(mentor);
  const taken = await start(mentor);
  await finishCheckout(
    da,
    providerWith((path) => path.endsWith("/capture") && "body"),
    mentor,
    taken.paymentId,
    false,
  );
  // Approved and the tab closed.
  await register(other);
  const approved = await start(other);
  paypal.orders.get(approved.orderId)!.approved = true;
  const mailed: string[] = [];
  const counts = await reconcileOpenPayments(events, provider(), 0, async (id) => {
    mailed.push(id);
  });
  assert.equal(counts.paid, 2);
  assert.deepEqual(mailed.sort(), [taken.paymentId, approved.paymentId].sort());
  assert.equal((await payment(taken.paymentId))?.status, "completed");
  assert.equal((await payment(approved.paymentId))?.status, "completed");
  // Nothing left to check, and a repeat mails no one.
  assert.equal((await reconcileOpenPayments(events, provider(), 0)).checked, 0);

  await db.prepare("UPDATE registration SET status = 'canceled'").run();
  await register(mentor);
  const waiting = await start(mentor);
  // Young attempts are left alone; PayPal unreachable changes nothing.
  assert.equal((await reconcileOpenPayments(events, provider(), 60_000)).checked, 0);
  const down = await reconcileOpenPayments(
    events,
    providerWith(() => timeout()),
    0,
  );
  assert.equal(down.unreachable, 1);
  assert.equal((await payment(waiting.paymentId))?.status, "created");
  // Never approved: still open, untouched. Dropped by PayPal: closed.
  await reconcileOpenPayments(events, provider(), 0);
  assert.equal((await payment(waiting.paymentId))?.status, "created");
  paypal.gone.add(waiting.orderId);
  assert.equal((await reconcileOpenPayments(events, provider(), 0)).failed, 1);
  assert.equal((await payment(waiting.paymentId))?.status, "failed");
});

test("an attempt never approved in seven hours is closed without asking PayPal", async () => {
  await register(mentor);
  const old = await start(mentor);
  await db
    .prepare("UPDATE payment SET created_at = created_at - 28800000 WHERE id = ?")
    .bind(old.paymentId)
    .run();
  const asked = paypal.calls.length;
  assert.equal((await reconcileOpenPayments(events, provider(), 0)).checked, 0);
  assert.equal(paypal.calls.length, asked);
  assert.equal((await payment(old.paymentId))?.status, "failed");
});

test("a refund that arrives before the site knows of the capture settles the payment first, then applies", async () => {
  await register(mentor);
  const first = await start(mentor);
  const held = paypal.orders.get(first.orderId)!;
  held.captured = true;
  const refund = (value: string) => ({
    event_type: "PAYMENT.CAPTURE.REFUNDED",
    resource: {
      id: "REF-1",
      amount: { currency_code: "USD", value },
      seller_payable_breakdown: { total_refunded_amount: { currency_code: "USD", value } },
      links: [{ rel: "up", href: `https://api.paypal.com/v2/payments/captures/${held.captureId}` }],
    },
  });
  assert.equal((await webhook(refund("45.50"))).status, 204);
  assert.equal((await payment(first.paymentId))?.status, "refunded");
  assert.equal((await registrations(mentor))[0].paymentStatus, "refunded");
  // A refund of a capture that is not this site's is passed over.
  const stranger = refund("45.50");
  stranger.resource.links[0].href = "https://api.paypal.com/v2/payments/captures/NOT-OURS";
  assert.equal((await webhook(stranger)).status, 204);
});

test("an order sends its own invoice number and refuses payments that clear later", async () => {
  await register(mentor);
  const { sent, context, paymentId } = await start(mentor);
  assert.equal(sent.purchase_units[0].invoice_id, paymentId);
  assert.equal(context.payment_method_preference, "IMMEDIATE_PAYMENT_REQUIRED");
});

test("a completed capture whose amount cannot be read is an error, not a guess", async () => {
  await register(mentor);
  const first = await start(mentor);
  await assert.rejects(webhook(captureCompleted(first.orderId, "45.5O")), {
    name: "PaymentProviderError",
  });
  assert.equal((await payment(first.paymentId))?.status, "created");
});

test("a token PayPal ended early is replaced once and the call repeated", async () => {
  let refused = 0;
  const flaky = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    if (path.startsWith("/v2/checkout/orders/") && refused++ === 0) {
      return Response.json({ error: "invalid_token" }, { status: 401 });
    }
    return fakeFetch(input, init);
  }) as typeof fetch;
  await register(mentor);
  const first = await start(mentor);
  const made = paymentProvider(KEYS as Env, flaky);
  assert.deepEqual(await made?.readOrder(first.orderId), {
    state: "open",
    approveUrl: `https://www.sandbox.paypal.com/checkoutnow?token=${first.orderId}`,
  });
  assert.equal(refused, 2);
});
