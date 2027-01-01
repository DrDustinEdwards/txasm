# Test meeting

A test meeting is a meeting nobody can find, reachable only by a private link an admin sends, in which every feature works (abstracts, review, decisions, registration, check-in, badges, certificates, email) and nothing counts toward a real record. Payments there use a pretend Test Payment, except a fee an admin marks Real Payment, which takes real money through PayPal.

## Making one

- Admins only. On the Meetings page, **New Test Meeting** makes one named from the platform settings (short name, else organization name, then "Test Meeting"), dated ahead, with the fees, abstract topics, and review criteria of the most recent real meeting that has fees, plus one fee, **Real Payment Test** ($1.00, "For testing online payment. Not a real registration.") marked Real Payment.
- A test meeting takes a seat (season and year) from the far end of the calendar (year 2200 downward), because a season and year are unique and a real meeting must never lose one. Its address is `test-<season>-<year>`.
- On a meeting's settings page an admin can also **Make This a Test Meeting**, but only while it has no registrations, payments or abstracts. The switch is checked again in the same statement that sets it. It keeps its season and year, so it never takes a real meeting's address. A test meeting never becomes a real one: a database trigger (`ck_edition_stays_test`) refuses it.
- **Delete Test Meeting** (admins only, confirmed with the counts) deletes the meeting and everything under it. The data layer refuses to delete a meeting that is not a test meeting (`da.testMeetings.remove`, tested).

## Practice for chairs

A chair of a test meeting can also do in it what an officer with Meetings and Registrations does (stage, dates, settings, abstract topics, fees) and give its roles, so they can run a whole meeting to try things. `Actor.practice` holds those meetings, `can(actor, area, editionId)` and `givesRoles` read it, and a meeting's action passes its own id. Deleting it, its private link and a Real Payment fee stay with the admins. A meeting becomes a test meeting only while empty and never turns back, so none of this reaches a real meeting.

## The private link

- The link is `/test-meeting/<slug>/<token>`. The token is 128 random bits (`crypto.getRandomValues`), stored as is in `edition.test_token` (unique), so an admin can show the link again, as with a check-in code. Only admins read it (`da.testMeetings.tokenFor`).
- A right token sets a cookie `tm_<editionId>` (HttpOnly, Secure, SameSite=Lax, Path=/, 30 days) holding a digest of the token, never the token itself, then redirects to the meeting page with the token gone from the address. A wrong token, another meeting's token and a real meeting's address are all 404.
- **Make a New Link** replaces the token: the old link and every cookie made from it stop at once.
- The cookie opens only the meeting it was made for.
- Compared with `safeEqual` (constant time).

## The one guard

`app/lib/test-meeting-guard.server.ts` is the root middleware (`app/root.tsx`). For every request whose route names a meeting (`slug`, `editionId`, `abstractId`, `registrationId`, `assignmentId`, or `document`, the slug of one of its documents; `MEETING_PARAMS` in `app/lib/test-meeting-access.ts`) it resolves the meeting and, if it is a test meeting, lets the request through only with its cookie or when the signed-in person runs it or holds a role in it (an admin, its chair, a reviewer or judge it was given, or an officer with Meetings or Registrations), so a reviewer's emailed work opens without the link. Everyone else gets a 404. It is drawn without the site's header, unlike a missing page's, because the guard answers before any page is read. Pages it lets through carry `Referrer-Policy: no-referrer`, `Cache-Control: private, no-store` and `X-Robots-Tag: noindex, nofollow`, and `/test-meeting/` is disallowed in robots.txt.

A new route that names a meeting by a new parameter must add it to `MEETING_PARAMS`; `tests/test-meeting-access.test.ts` fails for any route parameter that is neither a meeting parameter nor listed as naming no meeting.

## Left out of everything real

A test meeting is in no menu, `/meetings`, `/registration`, the home page's next meeting, archives, search, sitemap, `llms.txt`, feeds, a person's public record, awards pages, the Trail or structured data. The rule lives in one place, `app/lib/data-access/real-only.ts` (`realMeeting`, `inRealMeeting`), used by every query that spans meetings: listings, abstract search, program slugs, documents, people records (authored, served, awards, meetings attended), the membership list and rebuild (a test registration makes no membership), award counts and recipients, the nightly people-links job and service history. `tests/test-meeting-listings.test.ts` seeds a completed test meeting with an accepted abstract, a paid registration, an award recipient and a role, and asserts it is absent from each.

A person's own lists (My Registrations, My Abstracts, My Certificates, reviewer and judge lists) still show their own rows from a test meeting, so they can test those pages. Inside the meeting's own admin pages everything works.

## Banner

Every public and admin page of a test meeting shows a warning banner: "Test Meeting. Nothing here is real. Only a fee marked Real Payment takes money."

## Payments

Which provider takes a cart is decided on the server (`channelFor`/`channelOf` in `app/lib/data-access/payment-channel.ts`) and never from a form or a query word:

| Meeting | Cart                                       | Provider                                                              |
| ------- | ------------------------------------------ | --------------------------------------------------------------------- |
| Real    | any                                        | Live PayPal, always                                                   |
| Test    | every fee that costs money is Real Payment | Live PayPal (real money)                                              |
| Test    | no Real Payment fee                        | Test Payment (pretend, no network)                                    |
| Test    | both kinds                                 | Refused (`MIXED_CART`); register and pay for one kind, then the other |

- A fee is marked Real Payment with **Charge for Real Through PayPal** on the fee form. Admins only, test meeting only, in the data layer and in a database trigger. Real money moves.
- `start()` checks again that the provider that answered matches the channel, so a real meeting can never open a Test Payment and a pretend cart can never open PayPal.
- Test Payment rows are stored as provider `paypal` with `pretend = 1` (the database's provider word list is fixed); `providerOf(row)` reads them as `test`. Every payment in a test meeting has `is_test = 1`, so no real meeting's totals count it, including a Real Payment's real money.
- Real Payment: order, capture, webhook, refund and dispute go through the normal PayPal path. The PayPal webhook route has no meeting guard on purpose, since PayPal is not signed in. The Test Payment never receives webhooks. Refund a Real Payment in PayPal.
- On a pretend payment the Payments page shows **Test Tools** to simulate a refund, a dispute or a reversal (`app/lib/payments/test-events.server.ts`); they run the same webhook handler a real event would. They are refused for a real meeting's payment and for a Real Payment.

## Email

A mail from a test meeting sends normally, with the subject starting "[Test]" and the first line "This message is from a test meeting. Nothing in it is real." (`inTestMeeting` in `app/lib/email.server.ts`).

## Tests

`tests/test-meeting-access.test.ts` (guard, link, cookie, new link, headers, route coverage), `tests/test-meeting-listings.test.ts` (absence from every surface and record), `tests/test-meeting-payments.test.ts` (provider choice, mixed cart, no network, simulated events), `tests/test-meeting-data.test.ts` (admin only, flip rules, delete rules, fee rules, email), and the 0090 check in `tests/constraints.test.ts`.

## Limits

- A stored file of a deleted test meeting that cannot be deleted from storage is logged (`test_meeting_file_not_deleted`) and left; the rows are still removed.
- Only a Real Payment's refund must be done in PayPal itself.
