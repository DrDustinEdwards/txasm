-- Fix four award recipients whose names were cut at "pi" by the old mentor pattern in scripts/import-awards.ts
-- (Shapiro, Pickerill, Ping, Pinard). REVIEW BEFORE RUNNING; not a migration. Source: scripts/seed-data/awards.json, which
-- carries the same four rows with the corrected values (the old lines were re-read with the fixed pattern in
-- scripts/award-lines.ts; see tests/award-lines.test.ts).
--
-- Each row is found by its current wrong values (award slug, year, name, mentor text), so a row an admin has already
-- corrected by hand, or any other row, is not touched. The old values, with any person links, are saved in award_fix_2026_12_08; the
-- links are cleared because they point at people made from the wrong names ("Luke", "John", "Sara", "Brittany Sha").
-- After running, use People in the admin and run the name match again so the right people are made; the leftover
-- people named only "Luke", "John", "Sara" or "Brittany Sha" with no rows on them can be hidden or merged there.
-- Take a d1-dump first. Safe to run again (rows already fixed no longer match). Undo: fix-award-recipients-2026-12-08-undo.sql.

CREATE TABLE IF NOT EXISTS award_fix_2026_12_08 (
  recipient_id TEXT PRIMARY KEY, person_name TEXT NOT NULL, institution TEXT, mentor TEXT,
  person_id TEXT, mentor_person_id TEXT, abstract_id TEXT, new_person_name TEXT NOT NULL
);

INSERT OR IGNORE INTO award_fix_2026_12_08 (recipient_id, person_name, institution, mentor, person_id, mentor_person_id, abstract_id, new_person_name)
SELECT id, person_name, institution, mentor, person_id, mentor_person_id, abstract_id, 'Luke Pickerill' FROM award_recipient WHERE award_id = (SELECT id FROM award WHERE slug = 'sarah-a-mcintire-award') AND year = '2016' AND person_name = 'Luke' AND mentor = 'ckerill, University of Texas at Austin, Mentor: Gerald Palmer';
UPDATE award_recipient SET person_name = 'Luke Pickerill', institution = 'University of Texas at Austin', mentor = 'Gerald Palmer', person_id = NULL, mentor_person_id = NULL, abstract_id = NULL
WHERE award_id = (SELECT id FROM award WHERE slug = 'sarah-a-mcintire-award') AND year = '2016' AND person_name = 'Luke' AND mentor = 'ckerill, University of Texas at Austin, Mentor: Gerald Palmer';

INSERT OR IGNORE INTO award_fix_2026_12_08 (recipient_id, person_name, institution, mentor, person_id, mentor_person_id, abstract_id, new_person_name)
SELECT id, person_name, institution, mentor, person_id, mentor_person_id, abstract_id, 'Brittany Shapiro' FROM award_recipient WHERE award_id = (SELECT id FROM award WHERE slug = 'o-b-williams-award') AND year = '2023' AND person_name = 'Brittany Sha' AND mentor = 'ro, Texas A&M University Health Science Center, Mentor: Jon Skare';
UPDATE award_recipient SET person_name = 'Brittany Shapiro', institution = 'Texas A&M University Health Science Center', mentor = 'Jon Skare', person_id = NULL, mentor_person_id = NULL, abstract_id = NULL
WHERE award_id = (SELECT id FROM award WHERE slug = 'o-b-williams-award') AND year = '2023' AND person_name = 'Brittany Sha' AND mentor = 'ro, Texas A&M University Health Science Center, Mentor: Jon Skare';

INSERT OR IGNORE INTO award_fix_2026_12_08 (recipient_id, person_name, institution, mentor, person_id, mentor_person_id, abstract_id, new_person_name)
SELECT id, person_name, institution, mentor, person_id, mentor_person_id, abstract_id, 'Sara Ping' FROM award_recipient WHERE award_id = (SELECT id FROM award WHERE slug = 'joan-abramowitz-award') AND year = '2016' AND person_name = 'Sara' AND mentor = 'ng, University of Texas at Dallas, Mentor: Kelli Palmer';
UPDATE award_recipient SET person_name = 'Sara Ping', institution = 'University of Texas at Dallas', mentor = 'Kelli Palmer', person_id = NULL, mentor_person_id = NULL, abstract_id = NULL
WHERE award_id = (SELECT id FROM award WHERE slug = 'joan-abramowitz-award') AND year = '2016' AND person_name = 'Sara' AND mentor = 'ng, University of Texas at Dallas, Mentor: Kelli Palmer';

INSERT OR IGNORE INTO award_fix_2026_12_08 (recipient_id, person_name, institution, mentor, person_id, mentor_person_id, abstract_id, new_person_name)
SELECT id, person_name, institution, mentor, person_id, mentor_person_id, abstract_id, 'John Pinard' FROM award_recipient WHERE award_id = (SELECT id FROM award WHERE slug = 'joan-abramowitz-award') AND year = '2014' AND person_name = 'John' AND mentor = 'nard, Sam Houston State University, Mentor: Todd Primm';
UPDATE award_recipient SET person_name = 'John Pinard', institution = 'Sam Houston State University', mentor = 'Todd Primm', person_id = NULL, mentor_person_id = NULL, abstract_id = NULL
WHERE award_id = (SELECT id FROM award WHERE slug = 'joan-abramowitz-award') AND year = '2014' AND person_name = 'John' AND mentor = 'nard, Sam Houston State University, Mentor: Todd Primm';

-- Check: SELECT person_name, institution, mentor FROM award_recipient WHERE id IN (SELECT recipient_id FROM award_fix_2026_12_08);
