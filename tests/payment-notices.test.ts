import { BUYER_FAVOR, SELLER_FAVOR } from "../app/lib/vocab";
import { test } from "node:test";
import assert from "node:assert/strict";
import { handlePaymentWebhook, reconcileOpenPayments } from "../app/lib/payments/checkout.server";
import { getNotices } from "../app/lib/data-access";
import { paymentMailer } from "../app/lib/notify.server";
import { payerProblemNotice, organizerNotice } from "../app/lib/payment-notices";
import type { PaymentNoticeKind } from "../app/lib/payments/reconcile.server";
import {
  admin,
  captureCompleted,
  da,
  db,
  EDITION,
  events,
  mentor,
  ORIGIN,
  other,
  paymentWorld,
  paypal,
  provider,
  register,
  SIGNED,
  start,
  webhook,
} from "./payment-world";

// The mail about a payment that did not end as the payer expected, and the organizers' mail about a dispute: plain, with
// the next step and the Settings' contact address (docs/payments.md, "Mail about payments").
paymentWorld();

const mails: Array<[string, PaymentNoticeKind | undefined]> = [];
const receipt = async (paymentId: string, kind?: PaymentNoticeKind) => {
  mails.push([paymentId, kind]);
};
const hook = (event: unknown) =>
  handlePaymentWebhook(
    events,
    provider(),
    "paypal",
    new Request(`${ORIGIN}/api/payments/paypal/webhook`, {
      method: "POST",
      headers: SIGNED,
      body: JSON.stringify(event),
    }),
    receipt,
  );

const input = {
  amountCents: 4550,
  currency: "usd",
  meetingName: "Sample meeting",
  origin: ORIGIN,
  contact: "treasurer@example.org",
};

test("each payer notice says what happened and what happens next, and names the contact address it is given", () => {
  const says = {
    duplicate: /already paid[\s\S]*do not pay again/i,
    mismatch: /not the one owed[\s\S]*do not pay again/i,
    orphan: /canceled before the payment finished[\s\S]*write to/i,
    denied: /did not accept your payment[\s\S]*pay again from My Registrations/i,
  } as const;
  for (const kind of ["duplicate", "mismatch", "orphan", "denied"] as const) {
    const mail = payerProblemNotice(kind, input);
    assert.match(mail.text, says[kind], kind);
    assert.match(mail.text, /\$45\.50/);
    assert.match(mail.text, /write to treasurer@example\.org/);
    // Nothing is promised that the site does not do: no organizer review, refund or reply is stated.
    assert.doesNotMatch(mail.text, /will (review|check|refund|write)|refund it/i, kind);
    assert.match(mail.subject, /Sample meeting/);
    // No address of the site's is written into the copy: the one in the mail is the one passed in.
    const other = payerProblemNotice(kind, { ...input, contact: "someone.else@example.net" });
    assert.match(other.text, /someone\.else@example\.net/);
    assert.ok(!/treasurer@example\.org/.test(other.text));
    // With no address in Settings, the Contact page is named instead.
    assert.match(
      payerProblemNotice(kind, { ...input, contact: null }).text,
      /Contact page, .*\/contact/,
    );
  }
});

test("the organizers' notice names the case, its reason, when PayPal needs the answer, and what came back", () => {
  const base = {
    meetingName: "Sample meeting",
    paymentsUrl: `${ORIGIN}/admin/editions/e/payments`,
    captureId: "CAP-1",
    currency: "usd",
    amountCents: 4550,
    returnedCents: 0,
    reason: "MERCHANDISE_OR_SERVICE_NOT_RECEIVED",
    status: "WAITING_FOR_SELLER_RESPONSE",
    outcome: null,
    respondBy: new Date("2027-03-01T18:00:00Z"),
  };
  const opened = organizerNotice("dispute_opened", base);
  assert.match(opened.text, /merchandise or service not received/);
  assert.match(opened.text, /CAP-1/);
  assert.match(opened.text, /Mar(ch)? 1, 2027/);
  assert.match(opened.text, /payments\b/);
  const resolved = organizerNotice("dispute_resolved", {
    ...base,
    outcome: BUYER_FAVOR,
    returnedCents: 4550,
  });
  assert.match(resolved.text, /decided for the payer/);
  assert.match(resolved.text, /\$45\.50 went back to the payer/);
  assert.match(organizerNotice("reversed", { ...base, returnedCents: 4550 }).text, /reversed/);
  // Decided for the payer with no amount: it says so, and does not claim no money moved.
  const unreported = organizerNotice("dispute_resolved", {
    ...base,
    outcome: BUYER_FAVOR,
    returnedCents: 0,
  });
  assert.match(unreported.text, /gave no amount returned[\s\S]*Check the dispute in PayPal/);
  assert.doesNotMatch(unreported.text, /No money is recorded/);
});

test("a second payment, one for another amount and one for a canceled registration each tell their payer once", async () => {
  mails.length = 0;
  // A second payment: an organizer recorded the registration first.
  const reg = await register(mentor);
  const late = await start(mentor);
  await da.registrations.markPaid(admin, reg.id, { method: "check", ref: "1043" });
  const event = captureCompleted(late.orderId, "45.50", "CAP-DUP", "WH-DUP");
  await hook(event);
  await hook(event);
  assert.deepEqual(mails, [[late.paymentId, "duplicate"]]);

  // Another amount than owed.
  mails.length = 0;
  await register(other);
  const differs = await start(other);
  await hook(captureCompleted(differs.orderId, "10.00", "CAP-DIFF", "WH-DIFF"));
  await hook(captureCompleted(differs.orderId, "10.00", "CAP-DIFF", "WH-DIFF"));
  assert.deepEqual(mails, [[differs.paymentId, "mismatch"]]);
  // The mail names what was taken.
  const told = () => getNotices({ DB: db } as unknown as Env).payment(differs.paymentId);
  assert.equal((await told())?.amountCents, 1000);

  // A registration canceled while the payment was in flight.
  mails.length = 0;
  const canceled = await register(admin);
  const orphaned = await start(admin);
  await da.registrations.setStatus(admin, canceled.id, "canceled");
  await hook(captureCompleted(orphaned.orderId, "45.50", "CAP-ORPH", "WH-ORPH"));
  assert.deepEqual(mails, [[orphaned.paymentId, "orphan"]]);
});

test("a payment PayPal denies tells its payer; one the payer canceled, or an unapproved order PayPal dropped, does not", async () => {
  mails.length = 0;
  await db.prepare("UPDATE registration SET status = 'canceled'").run();
  await register(mentor);
  const denied = await start(mentor);
  const event = {
    id: "WH-DENIED",
    event_type: "PAYMENT.CAPTURE.DENIED",
    resource: { id: "CAP-D", supplementary_data: { related_ids: { order_id: denied.orderId } } },
  };
  await hook(event);
  await hook(event);
  assert.deepEqual(mails, [[denied.paymentId, "denied"]]);

  mails.length = 0;
  await register(mentor);
  const canceled = await start(mentor);
  await da.payments.markFailed(mentor, canceled.paymentId);
  await hook({
    ...event,
    id: "WH-DENIED-2",
    resource: { id: "CAP-D2", supplementary_data: { related_ids: { order_id: canceled.orderId } } },
  });
  assert.deepEqual(mails, []);

  // The scheduled check finding the order gone (voided or expired) says nothing: nothing was refused.
  await register(mentor);
  const gone = await start(mentor);
  paypal.gone.add(gone.orderId);
  await reconcileOpenPayments(events, provider(), 0, receipt);
  assert.deepEqual(mails, []);
  paypal.gone.delete(gone.orderId);
});

test("a capture PayPal refuses when the check tries to take it tells its payer", async () => {
  mails.length = 0;
  await db.prepare("UPDATE registration SET status = 'canceled'").run();
  await register(other);
  const approved = await start(other);
  const held = paypal.orders.get(approved.orderId);
  assert.ok(held);
  held.approved = true;
  paypal.declined = true;
  await reconcileOpenPayments(events, provider(), 0, receipt);
  assert.deepEqual(mails, [[approved.paymentId, "denied"]]);
  paypal.declined = false;
});

test("the mailer writes the payer's notice to the sent-mail log, and the organizers' to chairs, officers with the area and the contact address", async () => {
  const env = { DB: db, BETTER_AUTH_URL: ORIGIN } as unknown as Env;
  await db.batch([
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-else', 'fall-2027', 'Another meeting', 'fall', 2027, 'registration_open', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO user (id, email, name, created_at, updated_at) VALUES ('u-chair', 'chair@example.com', 'Chair', 1, 1), ('u-chair2', 'chair2@example.com', 'Chair2', 1, 1), ('u-off', 'officer@example.com', 'Off', 1, 1), ('u-off2', 'people@example.com', 'Off2', 1, 1)",
    ),
    db
      .prepare(
        "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g1', 'u-chair', 'chair', ?, 'active', 1), ('g2', 'u-chair2', 'chair', 'ed-else', 'active', 1)",
      )
      .bind(EDITION.id),
    db.prepare(
      "INSERT INTO branch_officer (id, section, role, name, sort_order, created_at, updated_at) VALUES ('b1', 'officer', 'Treasurer', 'T', 1, 1, 1), ('b2', 'officer', 'Secretary', 'S', 2, 1, 1), ('b3', 'past', 'Treasurer', 'Old', 3, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO officer_access (id, officer_id, user_id, areas, created_at, updated_at) VALUES ('a1', 'b1', 'u-off', 'registrations,people', 1, 1), ('a2', 'b2', 'u-off2', 'people', 1, 1)",
    ),
  ]);
  await da.settings.update(admin, { contactEmail: "contact@example.org" });

  await db.prepare("UPDATE registration SET status = 'canceled'").run();
  await register(mentor);
  const taken = await start(mentor);
  await db
    .prepare(
      "INSERT INTO payment_dispute (id, payment_id, edition_id, kind, provider_dispute_id, status, amount_cents, currency, returned_cents, created_at, updated_at) VALUES ('d1', ?, ?, 'dispute', 'PP-D-MAIL', 'OPEN', 4550, 'usd', 0, 1, 1)",
    )
    .bind(taken.paymentId, EDITION.id)
    .run();

  await paymentMailer(env)(taken.paymentId, "duplicate");
  // A second case on the same payment, newer and resolved: the notice for the first still describes the first.
  await db
    .prepare(
      `INSERT INTO payment_dispute (id, payment_id, edition_id, kind, provider_dispute_id, status, outcome, amount_cents, currency, returned_cents, resolved_at, created_at, updated_at) VALUES ('d2', ?, ?, 'dispute', 'PP-D-LATER', 'RESOLVED', '${SELLER_FAVOR}', 1000, 'usd', 0, 5, 5, 5)`,
    )
    .bind(taken.paymentId, EDITION.id)
    .run();
  const notices = getNotices(env);
  assert.equal((await notices.dispute(taken.paymentId, "PP-D-MAIL"))?.status, "OPEN");
  assert.equal((await notices.dispute(taken.paymentId, "PP-D-MAIL"))?.amountCents, 4550);
  assert.equal((await notices.dispute(taken.paymentId, "PP-D-LATER"))?.amountCents, 1000);
  assert.equal(await notices.dispute(taken.paymentId, "PP-D-NONE"), null);
  await paymentMailer(env)(taken.paymentId, "dispute_opened", "PP-D-MAIL");
  const log: Array<{ to_email: string; kind: string; subject: string }> = (
    await db
      .prepare("SELECT to_email, kind, subject FROM sent_email ORDER BY id")
      .all<{ to_email: string; kind: string; subject: string }>()
  ).results;
  const payer = log.filter((row) => row.subject.startsWith("Second payment"));
  assert.deepEqual(
    payer.map((row) => [row.to_email, row.kind]),
    [["mentor@example.com", "payment"]],
  );
  const organizers = log
    .filter((row) => /dispute opened/i.test(row.subject))
    .map((row) => row.to_email)
    .sort();
  assert.deepEqual(organizers, ["chair@example.com", "contact@example.org", "officer@example.com"]);
});

test("no PayPal call is made to send a notice", async () => {
  paypal.calls.length = 0;
  await webhook({ id: "WH-NOTHING", event_type: "BILLING.PLAN.CREATED", resource: { id: "P" } });
  assert.equal(paypal.to(/^\/v2\//).length, 0);
});

test("mail about real money taken in a test meeting is not marked as a test; a pretend payment's is", async () => {
  const notices = getNotices({ DB: db } as unknown as Env);
  const row = await db
    .prepare("SELECT id FROM payment WHERE pretend = 0 AND edition_id = ? LIMIT 1")
    .bind(EDITION.id)
    .first<{ id: string }>();
  assert.ok(row);
  await db.prepare("UPDATE edition SET is_test = 1 WHERE id = ?").bind(EDITION.id).run();
  assert.equal((await notices.payment(row.id))?.isTest, false);
  await db.prepare("UPDATE payment SET pretend = 1 WHERE id = ?").bind(row.id).run();
  assert.equal((await notices.payment(row.id))?.isTest, true);
});
