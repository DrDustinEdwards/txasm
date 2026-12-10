-- One-off, idempotent: gives each registration from before the ledger (registration_entry) the entries its payment
-- status implies, and caches its balance (registration.balance_cents). Until it runs, the app reads such a registration
-- as if it had them (app/lib/registration-money.ts impliedEntries), so running it changes nothing anyone sees; it only
-- makes the stored ledger match.
--
--   paid      a charge of the total and a payment of the total
--   refunded  that, and a refund of the total
--   waived    a charge of the total and a waiver of the total
--   unpaid    a charge of the total
--
-- Only a registration with no balance cached and no entries is touched, so running it twice, or after the app wrote
-- some registrations' entries itself, does nothing more. Dated at the registration's creation, and a payment at its
-- paid_at. Back up first with d1-dump.
--
-- Safe to run alongside traffic, statement by statement (D1 may run them as separate statements): each statement is
-- idempotent and touches only a registration with no balance cached. The app, meanwhile, writes a legacy registration's
-- implied entries in SQL only while its balance is still null and only for a kind that has no entry yet (entryWrites in
-- app/lib/data-access/registration-ledger.ts), and caches the balance in the same batch. So an entry of each kind is
-- written once, by whichever gets there first, and the balance is the sum of what exists
-- (tests/registration-backfill.test.ts runs an app write between the statements).
--
-- Apply with:
--   wrangler d1 execute txasm --file scripts/backfill-registration-entries.sql
--   (add --local for the local DB, --remote for production; run it only when Dustin says to).

INSERT INTO registration_entry (id, registration_id, edition_id, kind, amount_cents, currency, created_at)
SELECT lower(hex(randomblob(16))), r.id, r.edition_id, 'charge', r.total_cents, r.currency, r.created_at
FROM registration r
WHERE r.balance_cents IS NULL
  AND NOT EXISTS (SELECT 1 FROM registration_entry e WHERE e.registration_id = r.id);

INSERT INTO registration_entry (id, registration_id, edition_id, kind, amount_cents, currency, method, provider_ref, created_at)
SELECT lower(hex(randomblob(16))), r.id, r.edition_id, 'payment', -r.total_cents, r.currency,
  r.payment_method, r.payment_ref, coalesce(r.paid_at, r.created_at)
FROM registration r
WHERE r.balance_cents IS NULL
  AND r.payment_status IN ('paid', 'refunded')
  AND NOT EXISTS (SELECT 1 FROM registration_entry e WHERE e.registration_id = r.id AND e.kind = 'payment');

INSERT INTO registration_entry (id, registration_id, edition_id, kind, amount_cents, currency, method, created_at)
SELECT lower(hex(randomblob(16))), r.id, r.edition_id, 'refund', r.total_cents, r.currency,
  r.payment_method, r.updated_at
FROM registration r
WHERE r.balance_cents IS NULL
  AND r.payment_status = 'refunded'
  AND NOT EXISTS (SELECT 1 FROM registration_entry e WHERE e.registration_id = r.id AND e.kind = 'refund');

INSERT INTO registration_entry (id, registration_id, edition_id, kind, amount_cents, currency, created_at)
SELECT lower(hex(randomblob(16))), r.id, r.edition_id, 'waiver', -r.total_cents, r.currency, r.created_at
FROM registration r
WHERE r.balance_cents IS NULL
  AND r.payment_status = 'waived'
  AND NOT EXISTS (SELECT 1 FROM registration_entry e WHERE e.registration_id = r.id AND e.kind = 'waiver');

UPDATE registration
SET balance_cents = (SELECT coalesce(sum(e.amount_cents), 0) FROM registration_entry e WHERE e.registration_id = registration.id)
WHERE balance_cents IS NULL
  AND EXISTS (SELECT 1 FROM registration_entry e WHERE e.registration_id = registration.id);
