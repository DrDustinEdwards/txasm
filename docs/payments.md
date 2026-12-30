# Online payment for registrations

A signed-in person pays for every unpaid registration they made for a meeting in one go. The site sends them to
PayPal to approve the payment, takes the money when they come back, and marks each registration paid. PayPal also
tells the site about the approval and the payment through a webhook, and every five minutes the site asks PayPal about
any checkout that has not ended. So a payment still counts when the payer closes the tab early or a webhook is lost.

Until the three PayPal values below are set, the site takes no payments: the registration page shows no Pay button
and organizers record payments by hand on the admin list, as before. The code is safe to deploy first.

## What the treasurer does in PayPal

Do all of this once in the sandbox (a developer can do the sandbox run alone: "Testing in the sandbox" below), then repeat it for live.

1. Sign in at <https://developer.paypal.com/dashboard/> with the branch's PayPal business account. The switch at
   the top chooses Sandbox or Live.
2. Open "Apps & Credentials" and create an app (type "Merchant"), named for example `txasm registration`.
   The app page shows a **Client ID** and a **Secret**.
3. On the same app page, under "Webhooks", add a webhook:
   - URL: `https://txasm.org/api/payments/paypal/webhook`.
   - Events: `Checkout order approved`, `Payment capture completed`, `Payment capture pending`,
     `Payment capture denied`, `Payment capture declined`, `Payment capture refunded`, `Payment capture reversed`,
     `Customer dispute created`, `Customer dispute updated`, `Customer dispute resolved`. In PayPal's own names:
     `CHECKOUT.ORDER.APPROVED`, `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.PENDING`, `PAYMENT.CAPTURE.DENIED`,
     `PAYMENT.CAPTURE.DECLINED`, `PAYMENT.CAPTURE.REFUNDED`, `PAYMENT.CAPTURE.REVERSED`, `CUSTOMER.DISPUTE.CREATED`,
     `CUSTOMER.DISPUTE.UPDATED`, `CUSTOMER.DISPUTE.RESOLVED`. The three dispute events are new: add them to the existing
     webhook in PayPal (an app that was set up before this change does not send them until they are added).
     An event the site does not act on is answered and ignored, so a longer list does no harm.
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

## Testing in the sandbox without the treasurer's account

The sandbox is PayPal's separate test environment, with its own accounts and money, and a developer makes both the
seller and the buyer in it. Nothing here needs the branch's PayPal account or any live credential (PayPal Docs,
"Sandbox accounts": <https://developer.paypal.com/tools/sandbox/accounts/>).

1. Log in at <https://developer.paypal.com/dashboard/> with any PayPal login of your own. A first login creates a Default
   Application and two sandbox accounts, a personal one (the buyer) and a business one (the seller, which holds the API
   credentials); Testing Tools, Sandbox Accounts shows each one's email and password.
2. Apps & Credentials, Sandbox: open the Default Application or create an app. Copy its **Client ID** and **Secret**.
3. Run the site where PayPal can reach it. PayPal delivers webhooks only to HTTPS on port 443
   (<https://developer.paypal.com/api/rest/webhooks/rest.md>), so a plain `localhost` address cannot receive one. Put the
   three values and `PAYPAL_ENV=sandbox` in `.dev.vars` (the Webhook ID is step 5), run `npm run dev` and press `t`, Enter for
   a Cloudflare quick tunnel (<https://developers.cloudflare.com/workers/development-testing/local-dev-tunnels/>); its
   `*.trycloudflare.com` address is the origin the return and cancel links use. Do not set sandbox secrets on the live Worker:
   the Pay button would appear to every registrant.
4. On the app page, Webhooks, add `https://<the tunnel address>/api/payments/paypal/webhook` with the events listed above.
5. Copy the **Webhook ID** it shows into `PAYPAL_WEBHOOK_ID` and restart `npm run dev`. A new tunnel address needs a new
   webhook (or an edit of its URL) and its ID.
6. Sign in to the local site, register for a meeting that has a fee, press Pay, and sign in on PayPal's page with the
   sandbox **personal** account. Press "Finish payment" on the return page. The registration shows as paid, by PayPal, and
   the capture id is its reference. The capture's webhook then arrives and changes nothing a second time (see "How it works").
7. To see a refund and the webhook for it, open the sandbox business account at <https://www.sandbox.paypal.com/> and
   refund the payment: the payment and its registration show refunded.

What this cannot do: the dashboard's Webhooks simulator sends mock events that belong to no app, and PayPal says they
cannot be verified by posting back to verify-webhook-signature (their Webhook ID is the literal `WEBHOOK_ID`)
(<https://developer.paypal.com/api/rest/webhooks/simulator.md>). This site verifies by posting back, so a simulated event is
refused with a 400 by design; only an event from a real sandbox payment passes. The payer's login and approval happen on
PayPal's own pages, so that step cannot run in CI. Everything else is covered offline in `tests/payments.test.ts` and
`tests/payment-money.test.ts`, against a fake PayPal that answers with the documented Orders v2 and webhook shapes.

## How it works

- `app/lib/payments/provider.ts` is the interface: create a checkout, capture it, read where it stands, read a webhook.
  `paypal.server.ts` is PayPal (Orders v2 over fetch, no PayPal script on the page). `checkout.server.ts` picks the
  provider from the secrets and holds the moves the routes make.
- `app/lib/data-access/payments.ts` owns the `payment` table: one row per attempt, with the registrations it covers
  in `payment_registration`. The amount is summed there from what the payer's registrations still owe (see "The
  ledger") and is never read from the browser. PayPal's reported amount must equal it before anything is marked paid.
- Each order carries the payment's id as PayPal's invoice number (`invoice_id`, which PayPal keeps unique and shows the
  payer and in its reports) and as `custom_id`, and asks for `IMMEDIATE_PAYMENT_REQUIRED`, so an eCheck or any other
  payment that would clear days later is not offered.
- The registration page posts "Pay", which redirects to PayPal. PayPal returns the payer to
  `/meetings/<slug>/register/payment` with a GET (its return and cancel links are always GETs). That page only
  shows a "Finish payment" button (or "Close this payment" when `canceled=1` is on the link); nothing is captured or
  failed until the payer presses it, which POSTs to the same address. So a link, a prefetch or a crawler cannot
  capture or cancel anything. The POST captures and goes back to the registration page with the result.
- A payer who approves at PayPal and never presses the button is still charged, as PayPal's page told them ("Pay
  Now"): the `CHECKOUT.ORDER.APPROVED` webhook captures the order on the server, and so does the scheduled check below
  if that webhook is not subscribed or is lost. Money is taken only while the attempt is still for exactly what is
  owed; otherwise the attempt is closed.
- One function, `reconcilePayment` in `reconcile.server.ts`, asks PayPal where an open attempt stands and brings the
  site in line: a capture the site never heard of is recorded, an approved order still owed is captured, an order
  PayPal no longer holds is closed, one never approved is left. It runs in three places: the `payments-check` job
  (every five minutes, for attempts at least five minutes old, `cron.server.ts`), the approval webhook, and "Pay".
  The job closes, without asking PayPal, only an attempt still `created` (never approved) that is more than seven hours old (PayPal keeps an unapproved order six). A `pending` attempt is never closed by age; only PayPal's answer ends it.
  Each run asks about at most ten of PayPal's attempts, the longest unasked first, for at most 30 seconds, and stops at the first
  call PayPal does not answer; one attempt that cannot be settled fails the run after the others were handled. A
  payment the job finds already taken at PayPal is logged as the warning `payment_found_by_check`: its webhook was
  late or never came, and many of them mean a wrong `PAYPAL_WEBHOOK_ID` or a missing event. `payment_webhook_refused`
  is an error for the same reason.
- An attempt is marked `pending` before its capture is asked for, so a request that stops halfway leaves it for the job.
- Only PayPal's answer ends a `pending` attempt, since its money may have moved. The payer's "Close this payment",
  a new checkout and a registration changed meanwhile close only attempts still `created`. A pending attempt PayPal
  says was never approved is `created` again; one closed while its capture was on the way and never answered goes
  back to `pending`, so the job asks about it.
- The return and the webhook both complete a payment through one path that does nothing the second time: the covered registrations, their payment entries and the payment's own `completed` status are written in one `db.batch`, so a write that got to a registration first refuses the whole batch (nothing is half done) and `settle` reads again and retries, up to five passes.
- Starting a new attempt closes the payer's older open ones, and an attempt is not captured if what it covers
  changed since (a registration canceled, added, or recorded as paid by hand). A closed attempt can still be
  captured if the payer had already approved it (the webhook, or a tab left open), so this alone does not rule out
  two captures; the next two points catch that.
- Paid twice. `settle` first reads what each covered registration still owes. When none owes anything and one is
  already paid by something else (another capture, or an organizer's own record), the payment is marked `duplicate`
  instead of `completed`, the site logs `payment_duplicate` as an error, the Payments list says "Paid twice: refund due",
  and the registrations list shows "Refund Due". The registration stays paid by the first capture. The organizer refunds
  the duplicate in PayPal; the payment records what was refunded, and a full refund marks it `refunded` (the
  registrations are left alone) and clears the flag. A `mismatch` payment records its refunds the same way. This holds in either order the two captures arrive.
  A payment that covers several registrations is a duplicate only when none of them was still unpaid.
- No second checkout over an unsettled one. "Pay" first reconciles the payer's attempts for that meeting that have not ended (the newest ten).
  One that turns out paid is recorded and the page says so; one PayPal still holds for review answers "Your earlier
  payment for this meeting is still being confirmed"; one never approved and for exactly what is owed now sends the
  payer back to the same PayPal order; if PayPal cannot be reached, nothing new is opened. No clock decides: an
  attempt marked `pending` (a capture with no answer, or one PayPal reports as pending) blocks a new checkout for its
  registrations until PayPal says how it ended.
- A registration canceled while its payment was in flight is not marked paid. The payment still completes, the
  site logs `payment_orphan`, the Payments list says "Paid, registration canceled: refund due", and the registrations
  list shows "Canceled, Refund Due", so an organizer refunds it in PayPal.
- Starting a payment and finishing one are each limited per account, and the webhook per address
  (app/lib/rate-limits.server.ts). Past the finish limit nothing is asked of PayPal and the page says the payment is
  being processed; the webhook or the job takes an approved payment.
- A refund made in PayPal for the whole payment marks the payment and its registrations refunded: each paid registration
  gets its share back as a refund entry in its ledger (see "The ledger"). A part refund is kept on the payment and
  changes no registration (see "Part refunds"). A refund event for a capture the site has not recorded (its completion still on
  the way) has the site ask PayPal which order the capture belongs to, settle that payment, then apply the refund. A
  payment PayPal has already refunded when the site first reads it is recorded as taken and then refunded in the same way;
  no receipt or notice of a refused payment is sent for a whole refund.
- A webhook about money that matches no record here (an unknown order's capture, an unknown capture's refund, a dispute
  or reversal for an unknown capture, or one that cannot be read) is logged as an error and also stored (see "Events
  that match nothing"), never passed over quietly.
- Every request to PayPal times out after 10 seconds (`PAYPAL_TIMEOUT_MS` in `paypal.server.ts`), and a network
  failure, a timeout or an unreadable answer is a `PaymentProviderError`, never a refusal. Starting a checkout then
  says "Nothing was charged. Try again."; a capture that gets no answer leaves the attempt open and shows "pending",
  because the money may have moved, and the webhook, the scheduled check or the payer's next "Pay" settles it. A
  completed capture whose id or amount cannot be read is the same error, never a guess. A 401 drops the held token and
  repeats the call once. Only PayPal's own 422
  refusal marks an attempt failed. A webhook whose verification call cannot reach PayPal (no answer, or a 5xx) answers 500, so PayPal
  sends it again; any other answer but a verified one is a 400, which PayPal also sends again.
- The payer is mailed once when a payment completes, by whichever of the return, the webhook and the scheduled check
  records it (`notifyPayment` in `notify.server.ts`). See "Mail about a payment" for the other notices.

## The ledger

Every registration has a ledger, the `registration_entry` table: one signed row for each move of money, in whole cents.
A charge is positive, a payment negative, a refund positive (money handed back), a waiver negative, a change of type or
add-ons an adjustment (the difference, up or down), and money kept after the refund date a `kept` row. A hand-over to
another person is a row of 0 that only records who and when. The registration's balance is the sum: above zero it owes,
below zero it is owed back. The sum is cached in `registration.balance_cents` and `payment_status` is worked out from the
ledger, both written in the same batch as the entry, so they cannot disagree. A registration from before the ledger has no
cached balance, and the site reads what its payment status implies; `scripts/backfill-registration-entries.sql` (run only
when the owner says so) writes those entries once. Each row also records who and when, so the ledger is the record of
every change.

- Paying uses the balance due, not the total: all of it for an unpaid registration, only the difference for a paid one a
  change made dearer. `stillOwed` and "Pay" compare each line of an attempt with the balance due on that registration now, so
  an order approved before a change cannot be captured for the old amount (it is closed), and a changed registration
  starts a new order for exactly the difference. The difference goes through the same `startCheckout` as the Pay button
  (the register page lists it as a balance), so open attempts are reconciled with PayPal first. Each is its own PayPal order
  with its own id.
- `settle` gives every registration the payment covers, a canceled one too, a payment entry for its share. A canceled registration is not marked paid, but the money is on its ledger, so the whole of it shows as owed back. One brought back later is credited with it and owes only the difference. One that was paid by something
  else meanwhile (a check recorded while the checkout was open, or another capture) goes below zero, and the organizers'
  list shows the amount owed back. Nothing is lost when a group payment covers A, B and C and A and B were paid first: C is
  paid, A and B show what to return.
- Writes to a registration from the admin list, a change, a hand-over or a webhook are guarded on its `updated_at` and its `revision` (a new random value each guarded write gives it, so two writes in one millisecond are told apart): the one that reads it stale is refused ("changed meanwhile") and nothing it wrote is kept. When `settle` or a refund still finds the registrations changing after its last pass, it logs `payment_record_busy` as an error with the payment id and throws `PaymentBusyError`; the return from PayPal then shows "being confirmed" (the attempt is held as pending) and the webhook or the scheduled check records it. The entries a pre-ledger registration implies are inserted in SQL only while its balance is still null and only for a kind with no entry yet, so two writers, or the backfill running beside the app, write them once.
- Owed back and "refund due" never exceed the money received: a waived registration made cheaper has its waiver come down with the price, and a refund recorded for a registration that is not owed back adds a waiver for the excess instead of a balance due. That waiver is never silent: the registration's history lists it ("of the price forgiven, because that refund was not owed back").
- A hand-over to another person passes control to them when the one handing over registered it for themself (their own address is on it): the new person changes, cancels and pays it once signed in with that email, and the earlier person keeps only the receipt, with no answers, ticket or check-in code. The registration's certificate of attendance and the mail about its later changes go to the new person too; mail about money the earlier person paid still goes to them. A canceled unpaid registration can be retaken only by whoever controls it (or a chair). Addresses are compared without regard to case. When an organizer registered someone else, the organizer keeps control. Open checkouts for it are closed, and a refund owed stays owed to whoever paid.
- A payment is still `mismatch` when a registration was changed after the checkout began, so what PayPal took no longer
  equals what the registrations owe.

## Part refunds

A refund PayPal reports for less than the whole capture is stored, by PayPal's own refund id, in `payment_refund`, and its
sum on `payment.refunded_cents`; a repeated delivery of one refund counts once. When the event carries the capture's running
total (`seller_payable_breakdown.total_refunded_amount`) that figure is used; when it does not, the amounts of the refunds
stored by id are added, so two part refunds of 10 dollars read as 20. No registration changes, because a group payment
covers several people and only the organizers know whose money went back. The Payments list shows "Refund received, not
assigned", and each covered registration's own page says how much, until an organizer opens the registration's Record Refund, enters the amount and saves:
that writes a refund entry to its ledger (never more than it has paid), against the payment whose refund waits. A refund
recorded before PayPal reports it is matched to the one online payment that holds all the registration's money. The same Record Refund records a refund for a
canceled paid registration, which clears its "refund due". A refund event with no id still adds up (each is one refund of its amount), and cumulative totals arriving out of order never lower the total (the larger is kept). A refund of the whole capture is the one case the site assigns by
itself, and only to a registration that capture paid (a registration canceled before the capture landed counts, so a whole refund clears its refund due): one with a payment entry carrying the capture's id, or, before the ledger, whose payment reference is the capture. A registration paid by check is left alone. The site never asks PayPal to refund: the treasurer does that in PayPal first.

## The payments list

Officers of the "Registrations and Payments" area, the meeting's chairs and admins open Payments from the registrations
page (`app/routes/admin.editions.$editionId.payments.tsx`, built by `da.paymentList.list`, which refuses everyone else).
One row per payment: paid-on date, payer, what it covered, gross captured, PayPal fee at capture, net at capture, refunded, status, PayPal
capture id and flags (amount mismatch, orphan, unassigned refund, dispute). The filters are Money Taken (the default),
Needs Attention, Refunded, Disputes and Not Taken (attempts that took no money, or none PayPal has confirmed); the page searches payer, email, capture
id and what was covered. The totals rows sum what the filter shows, one row for each currency (money of two currencies is never added). The CSV (`.../payments/export`) has the same columns
for every payment that took money, whatever the page filter, and prefixes a cell that opens like a formula with an
apostrophe (`csvFile`).

Fee and net are `payment.fee_cents` and `payment.net_cents`, read from the capture's `seller_receivable_breakdown`
(`paypal_fee`, `net_amount`) when the return, the webhook or the scheduled check records it. They are the figures at
capture: a refund or dispute afterwards does not change them (whether PayPal returns its fee on a refund is not stated in
the documents read, so the headings say "at capture"). Both are null when PayPal sent no breakdown, and the list and CSV
then show a dash and leave that payment out of the fee and net totals. A payment from before these columns existed,
refunded ones included, is filled by the scheduled check (`fillMissingFees`) from `GET /v2/payments/captures/{id}`
(payments.json 2.12, `captures.get`, which shows a capture in any status): at most five a run, each payment asked at most
once a day, inside its own 15 seconds, and the first provider failure of any kind ends the run. A payment PayPal gives
no figures for keeps its dash and is asked again a day later. No migration rewrote old rows.

## Disputes and reversals

`CUSTOMER.DISPUTE.CREATED`, `UPDATED` and `RESOLVED` and `PAYMENT.CAPTURE.REVERSED` are recorded in `payment_dispute`
(one row per PayPal dispute id, or per reversal id), against the payment found by the dispute's `seller_transaction_id`
(the capture id), else its `invoice_number` (our payment id, which the order carries as `invoice_id`). The row holds the
status, life-cycle stage, reason, amount, the seller's response due date, the outcome and the amount returned. A repeated
delivery changes nothing; an update moves an open dispute only, one older than the case on file (the dispute's `update_time`, else the event's `create_time`) changes nothing, and a resolved one is final.

- Flags: the payments list shows "Dispute" while one is open, and the outcome after, until an
  organizer of the meeting (or an admin) marks the payment's resolved cases handled with Mark Handled; it is refused for an
  open dispute. A later case brings the flag back. Of several cases the list shows an open one, else one not handled yet,
  else the newest.
- Mail: opening, resolving and a reversal mail the organizers once each, describing the case that triggered the mail (see
  "Mail about a payment").
- Money: a resolved dispute whose outcome returns money to the payer (`dispute_outcome.amount_refunded`), and a reversal
  (its amount), go through the refund path of any refund, each under its own key in `payment_refund`
  (`dispute:<dispute id>`, `reversal:<reversal id>`), so two disputes on one capture both count and a repeat of one counts
  once (the first amount recorded for a case stands). The money is applied on every delivery, before the case is recorded
  and the organizers mailed, so a delivery that failed half way is finished by PayPal's retry. Refunds the seller made keep
  PayPal's own refund ids and, when PayPal gives a running total, that total; the money taken back by cases is added to it.
  Held at the capture: the refunded amount is never more than was captured, and when the figures add up to more (PayPal's
  documents do not say whether a dispute's `amount_refunded` already includes a refund the seller made, or whether a
  reversal repeats a dispute) the capture is recorded and an admin gets an unplaced event naming both figures. A whole return
  marks the payment and its registrations refunded; a part return shows "Refund received, not assigned" until an
  organizer records it.
- A seller-favor outcome records the outcome and returns nothing. A buyer-favor outcome that carries no refunded amount
  records zero returned (the site does not guess an amount), keeps an unplaced event for an admin, and flags the payment
  "Dispute resolved for the payer, no amount reported: check PayPal" until the payment's cases are marked handled; a later
  reversal does not clear it.
- An event whose currency is not the payment's (a refund, a dispute or a reversal) applies nothing and is kept as an
  unplaced event.

## Events that match nothing

An event about money that matches no payment (and an unreadable dispute or reversal) is stored in
`unmatched_payment_event`: the provider's event id (unique, so a repeat is one row), type, resource id, amount, received
time and a short summary built from the type, id and amount. The full payload is never stored, because it carries personal
data. Admins see the open ones under the payments list with a Mark Handled button; the first mark (who, when) is kept.
These events belong to no meeting, so only admins see them and no one is mailed. Approval and other events the site never
acts on are not stored.

## Mail about a payment

All of these go through the notices layout and are recorded in the sent-mail log under the kind "Payments".
The payer is told once for each of: a second payment for registrations already paid (duplicate), a payment taken for an
amount other than the one owed (mismatch), a payment taken for a registration that was canceled meanwhile (the payment
could not be matched to a live registration), a payment PayPal denied or declined, and a payment they approved that was not
taken because their registrations changed (nothing was charged). Each says what happened, what the payer
should not do (pay again) and where to write: the contact address from the site settings (the Contact page when none is
set). No review, refund or reply is promised, because the site has no stated policy for one. The organizers (the meeting's chairs, officers with the registrations area, and the settings contact address) are
mailed when a dispute opens, when it resolves and when a capture is reversed.

What an organizer records by hand is mailed too, under the kind "Registration": a payment (the amount recorded, not the
whole fee), a refund, a cancellation, and a restored registration. Waiving a fee and Mark Not Paid mail no one.

## Which price a checkout charges

A registration holds the price it was bought at (`feePrice` returns the held attendance price), so the total is a snapshot
taken at registration. A checkout charges the balance the payer saw at review, `dueCentsOf` of the registration, and
`stillOwed` and `current` compare the order against that same figure. So an early price does not lapse for someone who
registered before the early deadline, even if they pay after it, and nobody is charged a different amount than the one
shown; a registration made after the deadline pays the regular price. The deadline therefore limits registering, not
paying. If the society wants "pay by the deadline", that is a rule on payment, not on the price, and has to be added there.

## Adjusting a total

An organizer corrects a registration's total on its Change page ("Adjust Total", with a required reason). It is a change like
any other (`createRegistrationAdjust`): one guarded batch writes the new total, an adjustment entry in the ledger (the
difference, the old and new total, the reason and the organizer) and closes open checkouts, so the balance, status and
history follow. A dearer total on a paid registration owes the difference; a cheaper one is owed back and handled by Record
Refund. A waived price made cheaper brings its waiver down with it. The new total cannot be below the add-ons, a canceled,
refunded or finished-meeting registration is refused, and a registration written to meanwhile asks the organizer to open it
again. The registrant sees the history line; the reason is sent to organizers only.

## Sources for PayPal names

Webhook event names: PayPal's event-names reference (developer.paypal.com/api/rest/webhooks/event-names). Envelope (`id`,
`event_type`, `resource_type`, `summary`, `resource`) and the capture resource with `seller_receivable_breakdown`
(`gross_amount`, `paypal_fee`, `net_amount`): the webhooks overview sample and the Payments v2 OpenAPI file. Dispute
fields (`dispute_id`, `status`, `dispute_life_cycle_stage`, `reason`, `dispute_amount`, `disputed_transactions[]`
with `seller_transaction_id` and `invoice_number`, `dispute_outcome` with `outcome_code` and `amount_refunded`,
`seller_response_due_date`): the Customer Disputes v1 OpenAPI file. Not confirmed from PayPal's documents, and so read
defensively: that a `CUSTOMER.DISPUTE.*` event's `resource` is that dispute object; the body of a
`PAYMENT.CAPTURE.REVERSED` resource (read by its `/v2/payments/captures/` link and its `amount`; anything else is stored
as unmatched); and that `seller_transaction_id` is the capture id (the invoice number is the fallback). Check these in the
sandbox before relying on them.

## Adding Stripe

Registration code, the routes and the tables stay as they are. What is needed:

1. `app/lib/payments/stripe.server.ts` implementing `PaymentProvider`:
   - `createCheckout`: create a Checkout Session (`mode: payment`, one line item for the amount,
     `client_reference_id` the payment id, `success_url` and `cancel_url` as given). The session id is the order id
     and the session `url` is the approve link.
   - `capture`: retrieve the session; `payment_status: paid` is completed, with the PaymentIntent id as the capture
     id. Stripe has already taken the money, so this only reads.
   - `readOrder`: retrieve the session: paid is captured, open gives its `url` back, expired is gone. Stripe has no
     approved-and-not-taken state. `orderOfCapture`: the session whose PaymentIntent is the capture id.
   - `readWebhook`: check the `Stripe-Signature` header against the signing secret (HMAC, no call to Stripe), then
     map `checkout.session.completed` to completed, `checkout.session.expired` to failed and `charge.refunded` to
     refunded.
2. A branch in `paymentProvider` (`checkout.server.ts`) that returns it when `STRIPE_SECRET_KEY` and
   `STRIPE_WEBHOOK_SECRET` are set, and those two names in `app/env.d.ts` and `.dev.vars.example`.
3. `https://checkout.stripe.com` added to `formTargets` in `app/lib/security-headers.ts`, beside PayPal's.
4. A Stripe webhook endpoint at `/api/payments/stripe/webhook` for those three events.

The `payment.provider` column already allows `stripe`, and a registration paid through Stripe is recorded with the
method "Card".
