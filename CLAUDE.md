# CLAUDE.md - txasm

txasm.org: the meeting platform for the Texas Branch of the American Society for Microbiology. Each meeting is an edition; the same code runs every meeting.

## Rules for this repo

- **Data access.** D1 has no row-level security, so every authorization check lives in `getDataAccess(env)` (`app/lib/data-access.ts`). Conflict of interest is checked at assignment; the confidential comment is for chairs and admins only.
- **PayPal.** Not built yet. When it is, the webhook verifies its signature before acting, and PayPal keys never reach the client.
- **Uploads.** Abstracts allow only `<em>`, `<sup>` and `<sub>`, re-sanitized on every save. Image responses keep the sandboxed CSP and nosniff. The category value `brand_image` never changes, and brand images stay out of the public archive.
- **Cutover.** Never touch the old WordPress site or txasm.org DNS until cutover.
- **Production.** Never deploy, tag, release or run production DDL from a session, except a table drop Dustin approved on a card with row counts; a merge deploys. Back up and restore D1 only with d1-dump.

## Commands

- `npm run typecheck`, `npm run lint`, `npm test`.
