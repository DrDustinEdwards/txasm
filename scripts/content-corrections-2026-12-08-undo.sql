-- Undo of content-corrections-2026-12-08.sql, in reverse order. Restores each changed row from its fix20261208_* before-image.

-- ===== 09b-affiliation-typos =====
-- Undo for 09b-affiliation-typos.sql: puts every column this fix changed back from fix20261208_affiliation, then drops it.
-- Run the undo files in reverse numeric order. Harmless to re-run (the table is gone after the first run: the second run errors on the missing table, which is the signal that it was already undone).
UPDATE affiliation SET institution=(SELECT b.institution FROM fix20261208_affiliation b WHERE b.id=affiliation.id) WHERE id IN (SELECT id FROM fix20261208_affiliation);
DROP TABLE fix20261208_affiliation;

-- ===== 09-abstract-typos =====
-- Undo for 09-abstract-typos.sql: puts every column this fix changed back from fix20261208_abstract_typos, then drops it.
-- Run the undo files in reverse numeric order. Harmless to re-run (the table is gone after the first run: the second run errors on the missing table, which is the signal that it was already undone).
UPDATE abstract SET body_text=(SELECT b.body_text FROM fix20261208_abstract_typos b WHERE b.id=abstract.id), title=(SELECT b.title FROM fix20261208_abstract_typos b WHERE b.id=abstract.id), updated_at=(SELECT b.updated_at FROM fix20261208_abstract_typos b WHERE b.id=abstract.id) WHERE id IN (SELECT id FROM fix20261208_abstract_typos);
DROP TABLE fix20261208_abstract_typos;

-- ===== 08-abstract-hyphens =====
-- Undo for 08-abstract-hyphens.sql: puts every column this fix changed back from fix20261208_abstract_hyphens, then drops it.
-- Run the undo files in reverse numeric order. Harmless to re-run (the table is gone after the first run: the second run errors on the missing table, which is the signal that it was already undone).
UPDATE abstract SET body_text=(SELECT b.body_text FROM fix20261208_abstract_hyphens b WHERE b.id=abstract.id), title=(SELECT b.title FROM fix20261208_abstract_hyphens b WHERE b.id=abstract.id), updated_at=(SELECT b.updated_at FROM fix20261208_abstract_hyphens b WHERE b.id=abstract.id) WHERE id IN (SELECT id FROM fix20261208_abstract_hyphens);
DROP TABLE fix20261208_abstract_hyphens;

-- ===== 07-abstract-affiliation-fall-2010 =====
-- Undo for 07
DELETE FROM author_affiliation WHERE affiliation_id='8b632067-7b74-4d5a-9450-93b4de5e481b';
DELETE FROM affiliation WHERE id='8b632067-7b74-4d5a-9450-93b4de5e481b';

-- ===== 06-officers =====
-- Undo for 06-officers.sql: puts every column this fix changed back from fix20261208_branch_officer, then drops it.
-- Run the undo files in reverse numeric order. Harmless to re-run (the table is gone after the first run: the second run errors on the missing table, which is the signal that it was already undone).
UPDATE branch_officer SET affiliation=(SELECT b.affiliation FROM fix20261208_branch_officer b WHERE b.id=branch_officer.id), name=(SELECT b.name FROM fix20261208_branch_officer b WHERE b.id=branch_officer.id), term=(SELECT b.term FROM fix20261208_branch_officer b WHERE b.id=branch_officer.id), updated_at=(SELECT b.updated_at FROM fix20261208_branch_officer b WHERE b.id=branch_officer.id) WHERE id IN (SELECT id FROM fix20261208_branch_officer);
DROP TABLE fix20261208_branch_officer;

-- ===== 04-newsletter-editors =====
-- Undo for 04-newsletter-editors.sql: puts every column this fix changed back from fix20261208_document, then drops it.
-- Run the undo files in reverse numeric order. Harmless to re-run (the table is gone after the first run: the second run errors on the missing table, which is the signal that it was already undone).
UPDATE document SET editor=(SELECT b.editor FROM fix20261208_document b WHERE b.id=document.id), updated_at=(SELECT b.updated_at FROM fix20261208_document b WHERE b.id=document.id) WHERE id IN (SELECT id FROM fix20261208_document);
DROP TABLE fix20261208_document;

-- ===== 03-trail-fall-2026 =====
-- Undo for 03-trail-fall-2026.sql
DELETE FROM trail_meeting WHERE id='a12bd1bd-dc60-414e-bbc8-c972a45c7ba4' AND year=2026 AND season='fall';

-- ===== 02-award-bios =====
-- Undo for 02-award-bios.sql: puts every column this fix changed back from fix20261208_award, then drops it.
-- Run the undo files in reverse numeric order. Harmless to re-run (the table is gone after the first run: the second run errors on the missing table, which is the signal that it was already undone).
UPDATE award SET namesake_bio=(SELECT b.namesake_bio FROM fix20261208_award b WHERE b.id=award.id), updated_at=(SELECT b.updated_at FROM fix20261208_award b WHERE b.id=award.id) WHERE id IN (SELECT id FROM fix20261208_award);
DROP TABLE fix20261208_award;

-- ===== 01-award-recipients =====
-- Undo for 01-award-recipients.sql: puts every column this fix changed back from fix20261208_award_recipient, then drops it.
-- Run the undo files in reverse numeric order. Harmless to re-run (the table is gone after the first run: the second run errors on the missing table, which is the signal that it was already undone).
UPDATE award_recipient SET institution=(SELECT b.institution FROM fix20261208_award_recipient b WHERE b.id=award_recipient.id), mentor=(SELECT b.mentor FROM fix20261208_award_recipient b WHERE b.id=award_recipient.id), mentor_person_id=(SELECT b.mentor_person_id FROM fix20261208_award_recipient b WHERE b.id=award_recipient.id), person_id=(SELECT b.person_id FROM fix20261208_award_recipient b WHERE b.id=award_recipient.id), person_name=(SELECT b.person_name FROM fix20261208_award_recipient b WHERE b.id=award_recipient.id), placement=(SELECT b.placement FROM fix20261208_award_recipient b WHERE b.id=award_recipient.id), updated_at=(SELECT b.updated_at FROM fix20261208_award_recipient b WHERE b.id=award_recipient.id), year=(SELECT b.year FROM fix20261208_award_recipient b WHERE b.id=award_recipient.id) WHERE id IN (SELECT id FROM fix20261208_award_recipient);
DROP TABLE fix20261208_award_recipient;
