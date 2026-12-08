-- Undo of fix-award-recipients-2026-12-08.sql: puts the four rows back as they were, person links included, and drops
-- the saved copy. A row an admin changed since (its name is no longer the corrected one) is left alone and its saved
-- values are dropped with the table.

UPDATE award_recipient SET
  person_name = (SELECT b.person_name FROM award_fix_2026_12_08 b WHERE b.recipient_id = award_recipient.id),
  institution = (SELECT b.institution FROM award_fix_2026_12_08 b WHERE b.recipient_id = award_recipient.id),
  mentor = (SELECT b.mentor FROM award_fix_2026_12_08 b WHERE b.recipient_id = award_recipient.id),
  person_id = (SELECT b.person_id FROM award_fix_2026_12_08 b WHERE b.recipient_id = award_recipient.id),
  mentor_person_id = (SELECT b.mentor_person_id FROM award_fix_2026_12_08 b WHERE b.recipient_id = award_recipient.id),
  abstract_id = (SELECT b.abstract_id FROM award_fix_2026_12_08 b WHERE b.recipient_id = award_recipient.id)
WHERE EXISTS (SELECT 1 FROM award_fix_2026_12_08 b WHERE b.recipient_id = award_recipient.id AND b.new_person_name = award_recipient.person_name);

DROP TABLE award_fix_2026_12_08;
