-- Undo of fix-times-to-central-2026-12-08.sql: puts each moved value back and drops the helper tables.
-- Only rows still holding the value the fix wrote are restored; a row edited since keeps its newer value. The skipped
-- list (rows saved after the Central-time deploy, which the fix never moved) is dropped with the helper tables.

UPDATE edition SET registration_opens_at = (SELECT b.old_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'registration_opens_at')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'registration_opens_at' AND b.new_ms = edition.registration_opens_at);

UPDATE edition SET registration_closes_at = (SELECT b.old_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'registration_closes_at')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'registration_closes_at' AND b.new_ms = edition.registration_closes_at);

UPDATE edition SET submission_opens_at = (SELECT b.old_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'submission_opens_at')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'submission_opens_at' AND b.new_ms = edition.submission_opens_at);

UPDATE edition SET submission_deadline = (SELECT b.old_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'submission_deadline')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'submission_deadline' AND b.new_ms = edition.submission_deadline);

UPDATE edition SET review_deadline = (SELECT b.old_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'review_deadline')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'review_deadline' AND b.new_ms = edition.review_deadline);

UPDATE edition SET meeting_starts_at = (SELECT b.old_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'meeting_starts_at')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'meeting_starts_at' AND b.new_ms = edition.meeting_starts_at);

UPDATE edition SET meeting_ends_at = (SELECT b.old_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'meeting_ends_at')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'edition' AND b.row_id = edition.id AND b.col = 'meeting_ends_at' AND b.new_ms = edition.meeting_ends_at);

UPDATE registration_category SET early_until = (SELECT b.old_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'registration_category' AND b.row_id = registration_category.id AND b.col = 'early_until')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'registration_category' AND b.row_id = registration_category.id AND b.col = 'early_until' AND b.new_ms = registration_category.early_until);

UPDATE program_session SET starts_at = (SELECT b.old_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'program_session' AND b.row_id = program_session.id AND b.col = 'starts_at')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'program_session' AND b.row_id = program_session.id AND b.col = 'starts_at' AND b.new_ms = program_session.starts_at);

UPDATE program_session SET ends_at = (SELECT b.old_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'program_session' AND b.row_id = program_session.id AND b.col = 'ends_at')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'program_session' AND b.row_id = program_session.id AND b.col = 'ends_at' AND b.new_ms = program_session.ends_at);

UPDATE program_item SET starts_at = (SELECT b.old_ms FROM time_fix_2026_12_08 b WHERE b.tbl = 'program_item' AND b.row_id = program_item.id AND b.col = 'starts_at')
WHERE EXISTS (SELECT 1 FROM time_fix_2026_12_08 b WHERE b.tbl = 'program_item' AND b.row_id = program_item.id AND b.col = 'starts_at' AND b.new_ms = program_item.starts_at);

DROP TABLE time_fix_2026_12_08;
DROP TABLE time_fix_2026_12_08_dst;
DROP TABLE time_fix_2026_12_08_skipped;
