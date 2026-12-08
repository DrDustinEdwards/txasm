-- Backfill abstract.format for decisions released before releasing set it. REVIEW BEFORE RUNNING; not a migration
-- (devkit-migrations refuses a migration that updates rows). Gives an accepted abstract with a released accept
-- decision the decision's oral or poster, where format is still empty. Safe to run again.
-- Undo: set format back to NULL for the rows it wrote, listed first by the SELECT below (save its output before running).
--
-- SELECT a.id, a.format FROM abstract a WHERE a.format IS NULL AND a.status = 'accepted' AND EXISTS (SELECT 1 FROM decision d JOIN decision_release r ON r.abstract_id = d.abstract_id WHERE d.abstract_id = a.id AND d.outcome = 'accept' AND d.presentation_type IS NOT NULL);
-- Undo: UPDATE abstract SET format = NULL WHERE id IN (<the ids that query listed>);

UPDATE abstract SET format = (SELECT d.presentation_type FROM decision d WHERE d.abstract_id = abstract.id)
WHERE format IS NULL AND status = 'accepted' AND EXISTS (
  SELECT 1 FROM decision d JOIN decision_release r ON r.abstract_id = d.abstract_id
  WHERE d.abstract_id = abstract.id AND d.outcome = 'accept' AND d.presentation_type IS NOT NULL);
