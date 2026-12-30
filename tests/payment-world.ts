import { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor, getPaymentEvents } from "../app/lib/data-access";
import {
  handlePaymentWebhook,
  paymentProvider,
  startCheckout,
} from "../app/lib/payments/checkout.server";
import { openTestData } from "./d1";

// What the payment tests share: a meeting with one fee, three accounts, and a fake PayPal (a fetch that keeps orders in
// memory and answers with the documented Orders v2 and webhook shapes). A test file calls paymentWorld() once.
let mf: Miniflare;
export let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
export let da: Awaited<ReturnType<typeof openTestData>>["da"];
export let events: ReturnType<typeof getPaymentEvents>;
export const admin: Actor = {
  userId: "u-admin",
  grants: [{ role: "admin", editionId: null }],
} as Actor;
export const mentor: Actor = { userId: "u-mentor", grants: [] } as Actor;
export const other: Actor = { userId: "u-other", grants: [] } as Actor;
export const EDITION = { id: "ed-open", slug: "spring-2027", name: "Sample meeting" };
export const ORIGIN = "https://txasm.example";
export const KEYS = {
  PAYPAL_CLIENT_ID: "client",
  PAYPAL_CLIENT_SECRET: "secret",
  PAYPAL_WEBHOOK_ID: "WH-1",
};
let fee = "";
let serial = 0;

// The fake PayPal. `calls` is every request it got; `signature` is what verify-webhook-signature answers.
export interface Call {
  method: string;
  path: string;
  host: string;
  headers: Headers;
  body: string;
}
export const paypal = {
  calls: [] as Call[],
  orders: new Map<
    string,
    {
      value: string;
      captureId: string;
      captured: boolean;
      approved: boolean;
      // What PayPal says of the capture once made (COMPLETED unless set), and VOIDED for a voided order.
      captureStatus?: string;
      voided?: boolean;
      // What PayPal says it kept and what the account received (the capture's seller_receivable_breakdown); none when unset.
      fee?: string;
      net?: string;
    }
  >(),
  // Orders PayPal no longer holds (expired): reading one is a 404.
  gone: new Set<string>(),
  signature: "SUCCESS",
  declined: false,
  to(path: RegExp) {
    return this.calls.filter((call) => path.test(call.path));
  },
};

const order = (
  id: string,
  held: { value: string; captureId: string; captureStatus?: string; fee?: string; net?: string },
) => ({
  id,
  status: "COMPLETED",
  purchase_units: [
    {
      payments: {
        captures: [
          {
            id: held.captureId,
            status: held.captureStatus ?? "COMPLETED",
            amount: { currency_code: "USD", value: held.value },
            ...(held.fee
              ? {
                  seller_receivable_breakdown: {
                    gross_amount: { currency_code: "USD", value: held.value },
                    paypal_fee: { currency_code: "USD", value: held.fee },
                    net_amount: { currency_code: "USD", value: held.net },
                  },
                }
              : {}),
          },
        ],
      },
    },
  ],
});

export const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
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
      approved: false,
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
  if (call.path.startsWith("/v2/payments/captures/")) {
    const owner = [...paypal.orders].find(([, entry]) => entry.captureId === id);
    if (!owner) return Response.json({ name: "RESOURCE_NOT_FOUND" }, { status: 404 });
    const [, held] = owner;
    return Response.json({
      id,
      status: held.captureStatus ?? "COMPLETED",
      supplementary_data: { related_ids: { order_id: owner[0] } },
      ...(held.fee
        ? {
            seller_receivable_breakdown: {
              gross_amount: { currency_code: "USD", value: held.value },
              paypal_fee: { currency_code: "USD", value: held.fee },
              net_amount: { currency_code: "USD", value: held.net },
            },
          }
        : {}),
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
  if (call.method === "GET" && held && !paypal.gone.has(id)) {
    if (held.voided) return Response.json({ id, status: "VOIDED" });
    if (held.captured) return Response.json(order(id, held));
    if (held.approved) return Response.json({ id, status: "APPROVED" });
    return Response.json({
      id,
      status: "PAYER_ACTION_REQUIRED",
      links: [
        { rel: "payer-action", href: `https://www.sandbox.paypal.com/checkoutnow?token=${id}` },
      ],
    });
  }
  if (call.path === "/v1/notifications/verify-webhook-signature") {
    return Response.json({ verification_status: paypal.signature });
  }
  return Response.json({ name: "RESOURCE_NOT_FOUND" }, { status: 404 });
}) as typeof fetch;

export const provider = () => {
  const made = paymentProvider(KEYS as Env, fakeFetch);
  assert.ok(made);
  return made;
};

export const SIGNED = {
  "paypal-auth-algo": "SHA256withRSA",
  "paypal-cert-url": "https://api.paypal.com/cert.pem",
  "paypal-transmission-id": "tx-1",
  "paypal-transmission-sig": "c2ln",
  "paypal-transmission-time": "2027-02-01T00:00:00Z",
};
export const webhook = (event: unknown, headers: Record<string, string> = SIGNED) =>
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
export const captureCompleted = (
  orderId: string,
  value: string,
  captureId = `CAP-HOOK-${orderId}`,
  eventId = "WH-EVENT",
) => ({
  id: eventId,
  event_type: "PAYMENT.CAPTURE.COMPLETED",
  resource: {
    id: captureId,
    status: "COMPLETED",
    amount: { currency_code: "USD", value },
    supplementary_data: { related_ids: { order_id: orderId } },
  },
});

let person = 0;
export const register = (actor: Actor) =>
  da.registrations.register(actor, EDITION.id, {
    categoryId: fee,
    firstName: "Zed",
    lastName: "Quillfeather",
    email: `attendee${++person}@example.com`,
    photoOk: true,
  });

export async function start(actor: Actor) {
  const started = await startCheckout(da, events, provider(), actor, EDITION, ORIGIN);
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

export const payment = (id: string) =>
  db.prepare("SELECT * FROM payment WHERE id = ?").bind(id).first<Record<string, unknown>>();
export const registrations = async (actor: Actor) =>
  (await da.registrations.listForEdition(admin, EDITION.id)).filter(
    (row) => row.registeredById === actor.userId && row.status === "active",
  );

/** Registers the setup for one test file. */
export function paymentWorld() {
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
    // Attempts left open by an earlier test are not this test's to settle.
    await db
      .prepare("UPDATE payment SET status = 'failed' WHERE status IN ('created', 'pending')")
      .run();
  });

  after(() => mf.dispose());
}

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
export const providerWith = (failing: (path: string) => unknown) => {
  const made = paymentProvider(KEYS as Env, unreachable(failing) as typeof fetch);
  assert.ok(made);
  return made;
};
export const timeout = () => new DOMException("The operation timed out", "TimeoutError");
