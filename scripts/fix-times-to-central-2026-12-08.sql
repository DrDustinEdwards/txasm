-- Correct organizer-typed times to Central, 2026-12-08. REVIEW BEFORE RUNNING; not a migration. Order and checks:
-- docs/cutover.md ("One-off data fixes").
--
-- Until now every datetime-local field (meeting dates, deadlines, program times, early-price cutoff) was read as
-- UTC, so a time typed as "11:59 PM" was stored as 11:59 PM UTC. The site now reads what is typed as Central
-- (America/Chicago). This file moves each stored value forward by the Central offset at that wall-clock time
-- (6 hours in standard time, 5 in daylight time), so the stored instant is the time the organizer meant.
--
-- The Central-time code went live on 2026-12-08 at 10:04 UTC (1796724240000 ms, the merge). A time saved after that is
-- already Central and must not be moved again, so a row whose updated_at is after it (registration_category has no
-- updated_at: its created_at) is SKIPPED, not moved, and listed in time_fix_2026_12_08_skipped. Moved rows are compared on
-- the same cutoff, so running it any day gives the same answer. Nothing else is guessed.
--
-- REVIEW THE SKIPPED LIST after the run:   SELECT * FROM time_fix_2026_12_08_skipped;
-- For each row, open it in the admin screen and read its times. A time that still shows the old UTC reading (an evening
-- meeting shown a day early, a deadline hours early) is retyped there as the Central time meant; a time that already
-- reads right was saved after the deploy and is left alone. An early price (registration_category.early_until) that
-- was edited after the deploy cannot be told from one that was not (no updated_at): check every early price by hand
-- whatever the list says. An edit of any other field of an edition after the deploy also lists its times here: that is
-- the cost of not guessing.
--
-- Take a d1-dump first. Re-running is harmless (rows already moved are skipped by their old value). The old values are
-- kept in time_fix_2026_12_08; the undo file (fix-times-to-central-2026-12-08-undo.sql) puts them back and drops the
-- helper tables, the skipped list included.
--
-- Columns: edition.{registration_opens_at, registration_closes_at, submission_opens_at, submission_deadline,
-- review_deadline, meeting_starts_at, meeting_ends_at}, registration_category.early_until,
-- program_session.{starts_at, ends_at}, program_item.starts_at. program_session.session_date is a calendar date
-- (UTC midnight, shown by its UTC day) and is left alone. Archived meetings imported with a bare date (midnight
-- UTC) land on midnight Central of the same day. Local: wrangler d1 execute txasm --local --file <this file>.

CREATE TABLE IF NOT EXISTS time_fix_2026_12_08 (
  tbl TEXT NOT NULL, row_id TEXT NOT NULL, col TEXT NOT NULL, old_ms INTEGER NOT NULL, new_ms INTEGER NOT NULL,
  PRIMARY KEY (tbl, row_id, col)
);
-- Rows saved after the Central-time deploy: not moved, listed for a person to read (see the header).
CREATE TABLE IF NOT EXISTS time_fix_2026_12_08_skipped (
  tbl TEXT NOT NULL, row_id TEXT NOT NULL, saved_at INTEGER NOT NULL, label TEXT, PRIMARY KEY (tbl, row_id)
);
CREATE TABLE IF NOT EXISTS time_fix_2026_12_08_dst (year INTEGER PRIMARY KEY, cdt_from INTEGER NOT NULL, cdt_until INTEGER NOT NULL);
-- Daylight time in wall-clock milliseconds: from 2:00 AM on the second Sunday of March to 2:00 AM on the first
-- Sunday of November (the repeated 1:00 to 2:00 hour counts as daylight time, as the form reads it).
INSERT OR IGNORE INTO time_fix_2026_12_08_dst (year, cdt_from, cdt_until) VALUES
  (2020, 1583632800000, 1604196000000),
  (2021, 1615687200000, 1636250400000),
  (2022, 1647136800000, 1667700000000),
  (2023, 1678586400000, 1699149600000),
  (2024, 1710036000000, 1730599200000),
  (2025, 1741485600000, 1762048800000),
  (2026, 1772935200000, 1793498400000),
  (2027, 1804989600000, 1825552800000),
  (2028, 1836439200000, 1857002400000),
  (2029, 1867888800000, 1888452000000),
  (2030, 1899338400000, 1919901600000),
  (2031, 1930788000000, 1951351200000),
  (2032, 1962842400000, 1983405600000),
  (2033, 1994292000000, 2014855200000),
  (2034, 2025741600000, 2046304800000),
  (2035, 2057191200000, 2077754400000),
  (2036, 2088640800000, 2109204000000),
  (2037, 2120090400000, 2140653600000),
  (2038, 2152144800000, 2172708000000),
  (2039, 2183594400000, 2204157600000),
  (2040, 2215044000000, 2235607200000);

INSERT OR IGNORE INTO time_fix_2026_12_08_skipped (tbl, row_id, saved_at, label)
SELECT 'edition', x.id, x.updated_at, x.name FROM edition x WHERE x.updated_at > 1796724240000 AND (x.registration_opens_at IS NOT NULL OR x.registration_closes_at IS NOT NULL OR x.submission_opens_at IS NOT NULL OR x.submission_deadline IS NOT NULL OR x.review_deadline IS NOT NULL OR x.meeting_starts_at IS NOT NULL OR x.meeting_ends_at IS NOT NULL);
INSERT OR IGNORE INTO time_fix_2026_12_08_skipped (tbl, row_id, saved_at, label)
SELECT 'registration_category', x.id, x.created_at, x.label FROM registration_category x WHERE x.created_at > 1796724240000 AND x.early_until IS NOT NULL;
INSERT OR IGNORE INTO time_fix_2026_12_08_skipped (tbl, row_id, saved_at, label)
SELECT 'program_session', x.id, x.updated_at, x.title FROM program_session x WHERE x.updated_at > 1796724240000 AND (x.starts_at IS NOT NULL OR x.ends_at IS NOT NULL);
INSERT OR IGNORE INTO time_fix_2026_12_08_skipped (tbl, row_id, saved_at, label)
SELECT 'program_item', x.id, x.updated_at, x.custom_title FROM program_item x WHERE x.updated_at > 1796724240000 AND x.starts_at IS NOT NULL;

INSERT OR IGNORE INTO time_fix_2026_12_08 (tbl, row_id, col, old_ms, new_ms)
SELECT 'edition', x.id, 'registration_opens_at', x.registration_opens_at, x.registration_opens_at + 3600000 * CASE WHEN EXISTS (
  SELECT 1 FROM time_fix_2026_12_08_dst d WHERE x.registration_opens_at >= d.cdt_from AND x.registration_opens_at < d.cdt_until) THEN 5 ELSE 6 END
FROM edition x WHERE x.registration_opens_at IS NOT NULL AND x.updated_at <= 1796724240000;
UPDATE edition SET registration_opens_at = (SELECT b.new_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'registration_opens_at')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'registration_opens_at' AND b.old_ms = edition.registration_opens_at);

INSERT OR IGNORE INTO time_fix_2026_12_08 (tbl, row_id, col, old_ms, new_ms)
SELECT 'edition', x.id, 'registration_closes_at', x.registration_closes_at, x.registration_closes_at + 3600000 * CASE WHEN EXISTS (
  SELECT 1 FROM time_fix_2026_12_08_dst d WHERE x.registration_closes_at >= d.cdt_from AND x.registration_closes_at < d.cdt_until) THEN 5 ELSE 6 END
FROM edition x WHERE x.registration_closes_at IS NOT NULL AND x.updated_at <= 1796724240000;
UPDATE edition SET registration_closes_at = (SELECT b.new_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'registration_closes_at')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'registration_closes_at' AND b.old_ms = edition.registration_closes_at);

INSERT OR IGNORE INTO time_fix_2026_12_08 (tbl, row_id, col, old_ms, new_ms)
SELECT 'edition', x.id, 'submission_opens_at', x.submission_opens_at, x.submission_opens_at + 3600000 * CASE WHEN EXISTS (
  SELECT 1 FROM time_fix_2026_12_08_dst d WHERE x.submission_opens_at >= d.cdt_from AND x.submission_opens_at < d.cdt_until) THEN 5 ELSE 6 END
FROM edition x WHERE x.submission_opens_at IS NOT NULL AND x.updated_at <= 1796724240000;
UPDATE edition SET submission_opens_at = (SELECT b.new_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'submission_opens_at')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'submission_opens_at' AND b.old_ms = edition.submission_opens_at);

INSERT OR IGNORE INTO time_fix_2026_12_08 (tbl, row_id, col, old_ms, new_ms)
SELECT 'edition', x.id, 'submission_deadline', x.submission_deadline, x.submission_deadline + 3600000 * CASE WHEN EXISTS (
  SELECT 1 FROM time_fix_2026_12_08_dst d WHERE x.submission_deadline >= d.cdt_from AND x.submission_deadline < d.cdt_until) THEN 5 ELSE 6 END
FROM edition x WHERE x.submission_deadline IS NOT NULL AND x.updated_at <= 1796724240000;
UPDATE edition SET submission_deadline = (SELECT b.new_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'submission_deadline')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'submission_deadline' AND b.old_ms = edition.submission_deadline);

INSERT OR IGNORE INTO time_fix_2026_12_08 (tbl, row_id, col, old_ms, new_ms)
SELECT 'edition', x.id, 'review_deadline', x.review_deadline, x.review_deadline + 3600000 * CASE WHEN EXISTS (
  SELECT 1 FROM time_fix_2026_12_08_dst d WHERE x.review_deadline >= d.cdt_from AND x.review_deadline < d.cdt_until) THEN 5 ELSE 6 END
FROM edition x WHERE x.review_deadline IS NOT NULL AND x.updated_at <= 1796724240000;
UPDATE edition SET review_deadline = (SELECT b.new_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'review_deadline')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'review_deadline' AND b.old_ms = edition.review_deadline);

INSERT OR IGNORE INTO time_fix_2026_12_08 (tbl, row_id, col, old_ms, new_ms)
SELECT 'edition', x.id, 'meeting_starts_at', x.meeting_starts_at, x.meeting_starts_at + 3600000 * CASE WHEN EXISTS (
  SELECT 1 FROM time_fix_2026_12_08_dst d WHERE x.meeting_starts_at >= d.cdt_from AND x.meeting_starts_at < d.cdt_until) THEN 5 ELSE 6 END
FROM edition x WHERE x.meeting_starts_at IS NOT NULL AND x.updated_at <= 1796724240000;
UPDATE edition SET meeting_starts_at = (SELECT b.new_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'meeting_starts_at')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'meeting_starts_at' AND b.old_ms = edition.meeting_starts_at);

INSERT OR IGNORE INTO time_fix_2026_12_08 (tbl, row_id, col, old_ms, new_ms)
SELECT 'edition', x.id, 'meeting_ends_at', x.meeting_ends_at, x.meeting_ends_at + 3600000 * CASE WHEN EXISTS (
  SELECT 1 FROM time_fix_2026_12_08_dst d WHERE x.meeting_ends_at >= d.cdt_from AND x.meeting_ends_at < d.cdt_until) THEN 5 ELSE 6 END
FROM edition x WHERE x.meeting_ends_at IS NOT NULL AND x.updated_at <= 1796724240000;
UPDATE edition SET meeting_ends_at = (SELECT b.new_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'meeting_ends_at')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'meeting_ends_at' AND b.old_ms = edition.meeting_ends_at);

INSERT OR IGNORE INTO time_fix_2026_12_08 (tbl, row_id, col, old_ms, new_ms)
SELECT 'registration_category', x.id, 'early_until', x.early_until, x.early_until + 3600000 * CASE WHEN EXISTS (
  SELECT 1 FROM time_fix_2026_12_08_dst d WHERE x.early_until >= d.cdt_from AND x.early_until < d.cdt_until) THEN 5 ELSE 6 END
FROM registration_category x WHERE x.early_until IS NOT NULL AND x.created_at <= 1796724240000;
UPDATE registration_category SET early_until = (SELECT b.new_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'registration_category' AND b.row_id = registration_category.id AND b.col = 'early_until')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'registration_category' AND b.row_id = registration_category.id AND b.col = 'early_until' AND b.old_ms = registration_category.early_until);

INSERT OR IGNORE INTO time_fix_2026_12_08 (tbl, row_id, col, old_ms, new_ms)
SELECT 'program_session', x.id, 'starts_at', x.starts_at, x.starts_at + 3600000 * CASE WHEN EXISTS (
  SELECT 1 FROM time_fix_2026_12_08_dst d WHERE x.starts_at >= d.cdt_from AND x.starts_at < d.cdt_until) THEN 5 ELSE 6 END
FROM program_session x WHERE x.starts_at IS NOT NULL AND x.updated_at <= 1796724240000;
UPDATE program_session SET starts_at = (SELECT b.new_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'program_session' AND b.row_id = program_session.id AND b.col = 'starts_at')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'program_session' AND b.row_id = program_session.id AND b.col = 'starts_at' AND b.old_ms = program_session.starts_at);

INSERT OR IGNORE INTO time_fix_2026_12_08 (tbl, row_id, col, old_ms, new_ms)
SELECT 'program_session', x.id, 'ends_at', x.ends_at, x.ends_at + 3600000 * CASE WHEN EXISTS (
  SELECT 1 FROM time_fix_2026_12_08_dst d WHERE x.ends_at >= d.cdt_from AND x.ends_at < d.cdt_until) THEN 5 ELSE 6 END
FROM program_session x WHERE x.ends_at IS NOT NULL AND x.updated_at <= 1796724240000;
UPDATE program_session SET ends_at = (SELECT b.new_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'program_session' AND b.row_id = program_session.id AND b.col = 'ends_at')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'program_session' AND b.row_id = program_session.id AND b.col = 'ends_at' AND b.old_ms = program_session.ends_at);

INSERT OR IGNORE INTO time_fix_2026_12_08 (tbl, row_id, col, old_ms, new_ms)
SELECT 'program_item', x.id, 'starts_at', x.starts_at, x.starts_at + 3600000 * CASE WHEN EXISTS (
  SELECT 1 FROM time_fix_2026_12_08_dst d WHERE x.starts_at >= d.cdt_from AND x.starts_at < d.cdt_until) THEN 5 ELSE 6 END
FROM program_item x WHERE x.starts_at IS NOT NULL AND x.updated_at <= 1796724240000;
UPDATE program_item SET starts_at = (SELECT b.new_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'program_item' AND b.row_id = program_item.id AND b.col = 'starts_at')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'program_item' AND b.row_id = program_item.id AND b.col = 'starts_at' AND b.old_ms = program_item.starts_at);

-- Check: SELECT * FROM time_fix_2026_12_08_skipped;  (the rows to read by hand, see the header)
-- Check: SELECT tbl, count(*) FROM time_fix_2026_12_08 GROUP BY tbl;  (what was moved)
