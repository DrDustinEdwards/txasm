# Online payment for registrations

A signed-in person pays for every unpaid registration they made for a meeting in one go. The site sends them to
PayPal to approve the payment, takes the money when they come back, and marks each registration paid. PayPal also
tells the site about the payment through a webhook, so a payment still counts when the payer closes the tab early.

Until the three PayPal values below are set, the site takes no payments: the registration page shows no Pay button
and organizers record payments by hand on the admin list, as before. The code is safe to deploy first.

## What the treasurer does in PayPal

Do all of this once in the sandbox, test it, then repeat it for live.

1. Sign in at <https://developer.paypal.com/dashboard/> with the branch's PayPal business account. The switch at
   the top chooses Sandbox or Live.
2. Open "Apps & Credentials" and create an app (type "Merchant"), named for example `txasm registration`.
   The app page shows a **Client ID** and a **Secret**.
3. On the same app page, under "Webhooks", add a webhook:
   - URL: `https://txasm.org/api/payments/paypal/webhook` (before the cutover, the workers.dev address of the
     site with the same path).
   - Events: `Payment capture completed`, `Payment capture denied`, `Payment capture declined`,
     `Payment capture refunded`, `Payment capture reversed`. In PayPal's own names: `PAYMENT.CAPTURE.COMPLETED`,
     `PAYMENT.CAPTURE.DENIED`, `PAYMENT.CAPTURE.DECLINED`, `PAYMENT.CAPTURE.REFUNDED`, `PAYMENT.CAPTURE.REVERSED`.
   - After saving, the list shows the webhook's **Webhook ID**.
4. Send the three values to the site's owner by a private channel, never by email in plain text.

## Where each value goes

| PayPal value | Worker secret          |
| ------------ | ---------------------- |
| Client ID    | `PAYPAL_CLIENT_ID`     |
| Secret       | `PAYPAL_CLIENT_SECRET` |
| Webhook ID   | `PAYPAL_WEBHOOK_ID`    |

Each is set with `npx wrangler secret put <NAME>`. `PAYPAL_ENV` is set the same way: `sandbox` (also what an unset
value means) or `live`. Sandbox values only work with `sandbox` and live values only with `live`; a webhook ID
belongs to the app and the mode it was made in. Locally they go in `.dev.vars` (see `.dev.vars.example`).

To test in the sandbox: create a sandbox personal account under "Testing Tools", register for a meeting on the site,
press Pay, and sign in to PayPal with the sandbox account. The registration shows as paid, by PayPal, with PayPal's
capture id as its reference on the admin list.

## How it works

- `app/lib/payments/provider.ts` is the interface: create a checkout, capture it, read a webhook.
  `paypal.server.ts` is PayPal (Orders v2 over fetch, no PayPal script on the page). `checkout.server.ts` picks the
  provider from the secrets and holds the three moves the routes make.
- `app/lib/data-access/payments.ts` owns the `payment` table: one row per attempt, with the registrations it covers
  in `payment_registration`. The amount is summed there from the payer's unpaid registrations and is never read
  from the browser. PayPal's reported amount must equal it before anything is marked paid.
- The registration page posts "Pay now", which redirects to PayPal. PayPal returns the payer to
  `/meetings/<slug>/register/payment` with a GET (its return and cancel links are always GETs). That page only
  shows a "Finish payment" button (or "Close this payment" when `canceled=1` is on the link); nothing is captured or
  failed until the payer presses it, which POSTs to the same address. So a link, a prefetch or a crawler cannot
  capture or cancel anything. The POST captures and goes back to the registration page with the result. A payer who
  approves at PayPal and never presses the button has approved but not captured: PayPal sends no completed event for
  an uncaptured order, so the registration stays unpaid and "Pay now" starts a fresh attempt.
- The return and the webhook both complete a payment through one transaction that does nothing the second time.
- Starting a new attempt closes the payer's older open ones, and an attempt is not captured if what it covers
  changed since (a registration canceled, added, or recorded as paid by hand). A closed attempt can still be
  captured if the payer had already approved it (the webhook, or a tab left open), so this alone does not rule out
  two captures; the next two points catch that.
- Paid twice. `settle` marks the registrations first and reads how many rows that changed. When it changed none,
  and a registration the payment covers is already paid by something else (another capture, or an organizer's own
  record), the payment is marked `duplicate` instead of `completed`, the site logs `payment_duplicate` as an error,
  and the admin registrations list shows "Paid twice: refund due" on the row. The registration stays paid by the
  first capture. The organizer refunds the duplicate in PayPal; a full refund of it marks the payment `refunded`
  (the registrations are left alone) and the pill goes away. This holds in either order the two captures arrive.
  A payment that covers several registrations is a duplicate only when none of them was still unpaid.
- No second checkout over an unanswered capture. When a capture gets no answer, or PayPal says it is pending, the
  attempt is marked `pending`: the money may have moved. For the next hour, "Pay now" for the same registrations
  says "Your earlier payment for this meeting is still being confirmed" and asks PayPal for nothing; the webhook (or
  the payer's return) settles the attempt. After an hour the payer may try again, the old attempt is closed, and a
  capture of it that lands later is caught as a duplicate. `payment.status` is plain text, so `pending` and
  `duplicate` needed no migration.
- A registration canceled while its payment was in flight is not marked paid. The payment still completes, the
  site logs `payment_orphan`, and the admin registrations list shows the row as "Paid, registration canceled: refund
  due" so an organizer refunds it in PayPal.
- Starting a payment is limited per account, and the webhook per address (app/lib/rate-limits.server.ts).
- A refund made in PayPal for the whole payment marks the payment and its registrations refunded. A part refund
  changes nothing on the site; the organizer sets the registration on the admin list.
- Every request to PayPal times out after 10 seconds (`PAYPAL_TIMEOUT_MS` in `paypal.server.ts`), and a network
  failure, a timeout or an unreadable answer is a `PaymentProviderError`, never a refusal. Starting a checkout then
  says "Nothing was charged. Try again."; a capture that gets no answer leaves the attempt open and shows "pending",
  because the money may have moved, and the webhook (or the payer's next return) settles it. Only PayPal's own 422
  refusal marks an attempt failed. A webhook whose verification call cannot reach PayPal answers 500, so PayPal sends
  it again.
- `sendPaymentReceipt` in `checkout.server.ts` is where a receipt will be mailed once the site sends mail.

## Adding Stripe

Registration code, the routes and the tables stay as they are. What is needed:

1. `app/lib/payments/stripe.server.ts` implementing `PaymentProvider`:
   - `createCheckout`: create a Checkout Session (`mode: payment`, one line item for the amount,
     `client_reference_id` the payment id, `success_url` and `cancel_url` as given). The session id is the order id
     and the session `url` is the approve link.
   - `capture`: retrieve the session; `payment_status: paid` is completed, with the PaymentIntent id as the capture
     id. Stripe has already taken the money, so this only reads.
   - `readWebhook`: check the `Stripe-Signature` header against the signing secret (HMAC, no call to Stripe), then
     map `checkout.session.completed` to completed, `checkout.session.expired` to failed and `charge.refunded` to
     refunded.
2. A branch in `paymentProvider` (`checkout.server.ts`) that returns it when `STRIPE_SECRET_KEY` and
   `STRIPE_WEBHOOK_SECRET` are set, and those two names in `app/env.d.ts` and `.dev.vars.example`.
3. `https://checkout.stripe.com` added to `formTargets` in `app/lib/security-headers.ts`, beside PayPal's.
4. A Stripe webhook endpoint at `/api/payments/stripe/webhook` for those three events.

The `payment.provider` column already allows `stripe`, and a registration paid through Stripe is recorded with the
method "Card".
