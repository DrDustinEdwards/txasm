# Mail that bounces

How the site learns that an address is undeliverable, and what it does about it.

## What Cloudflare does

Cloudflare Email Service suppresses an address after a hard bounce or a spam complaint. Its Suppressions page says:
"Suppression lists prevent Email Service from sending to recipients who should not receive mail." A complaint is
suppressed with no expiration; a hard bounce for a mailbox or domain that does not exist is too, and other recipient-side
permanent rejections for 7 days; a soft bounce for 24 hours.

Each sending domain has a **Drop suppressed recipients** setting, off by default. Off, the Workers binding "Throws
`E_RECIPIENT_SUPPRESSED` and rejects the `send()` call when any recipient is suppressed". On, it "Removes suppressed
recipients and processes the remaining recipients", so a send to one suppressed address would look successful and the site
would never learn. **Leave it off.**

## Why events are not the answer

The Event subscriptions page lists `message.bounced` and `message.complained`, but says: "Email Service publishes Email
Sending events for messages sent from an enabled sending domain to verified destination addresses." Those are the
account's destination addresses (the ones Email Routing forwards to), not the branch's members. So a Queues subscription
would not carry a member's bounce, and the site has no queue consumer. Not proved against the live service: if a bounce
event for an ordinary recipient ever shows up in a queue, a consumer is a small addition.

## What the site does instead

1. **A refused send marks the address.** `sendDeliverable` (`app/lib/deliverability.server.ts`) is the send for mail to a
   person (notices, reminders, decisions). When the binding answers `E_RECIPIENT_SUPPRESSED`, the address gets a row in
   `undeliverable_address` with the reason `suppressed`.
2. **A weekly read marks the rest.** The `suppression-sync` job (Sundays 03:00 UTC, `app/lib/suppression-sync.server.ts`) reads the
   account's suppression list (`GET /accounts/{account_id}/email/sending/suppressions`, `reason` `hard_bounce` and
   `complaint`, up to 10,000 of each; a longer list logs `suppression_sync_truncated` and the run reports `truncated`) and marks every address the site holds on a person, an account or a registration
   with the reason `hard_bounce` or `complaint`. A soft bounce is never marked.
3. **A marked address is skipped.** `sendDeliverable` sends to another verified, unmarked address of the same person (the
   preferred one first) when there is one, and otherwise sends nothing and returns the code `undeliverable`, which the
   sent-mail log shows as a failed send. The log names counts (`mail_skipped_undeliverable`,
   `mail_marked_undeliverable`), never an address. A `.invalid` address (a deleted account's records) is never mailed
   (`no_mailbox`). The sent-mail log holds the address the mail went to. The sign-in mail is not skipped: it goes to the address typed.
4. **Admins see it as a fact.** The person page shows a **Bounced** (or **Spam Complaint**) pill with the date beside the
   address, and a **Clear Bounce** button for when a person gives that address again. There is no list, count or filter of
   bounced people: a bounce is a record, not a task. Clearing first deletes the address from Cloudflare's suppression list
   (`DELETE .../suppressions/{id}`), so the weekly read does not mark it again. An entry Cloudflare holds `read_only`
   cannot be lifted by the account, so the clear is refused and the bounce stays.

## Steps at merge (Cloudflare, by hand)

1. **Check the setting.** Email Service, the `txasm.org` sending domain: **Drop suppressed recipients** is off.
2. **Make an API token** with the single permission Account, Email Sending, Write (`Email Sending Write`: the weekly
   read needs Read, and Clear Bounce deletes the Cloudflare entry, which needs Write).
3. **Set the two values on the Worker:**
   `npx wrangler secret put EMAIL_SUPPRESSIONS_TOKEN` (the token) and `npx wrangler secret put CLOUDFLARE_ACCOUNT_ID` (the
   account id). Until both exist the job logs `suppression_sync_skipped` and does nothing; sends still mark refused addresses.
4. **Run the job once** after the deploy from Capsid Admin's `run_job` (`suppression-sync`) to mark what is already on the
   list; the log shows `suppression_sync` with `read` and `marked`.

No queue, subscription or binding is needed. The migration (`0091_undeliverable_address`) adds one table and changes no row.

# Reminders a chair sends

No reminder runs on a schedule; a chair presses a button. Each lists who it reaches before sending, asks to confirm,
logs one row per person under its own kind, skips anyone sent it in the last 12 hours, and mails at most 40 people a click.

- **Reviewer, Judge, and Draft Reminders** share one panel and one send (`remindOpenWork`, `app/lib/outreach.server.ts`).
  Reviewer and draft reminders are on a meeting's Abstracts page; judge reminders are on Judging.
- **Draft Reminders** (`draft_reminder`) are offered only while submission is open, to the account that owns each draft.
  Left out: a draft with no title, text, topic, or level, and one an organizer started.
