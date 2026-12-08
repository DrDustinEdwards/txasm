-- One row for each abstract that exists now; the insert trigger on abstract_search fills abstract_fts as each row lands.
-- Abstracts written after 0055 are already there, so a row is never written twice.
INSERT INTO abstract_search (abstract_id, title, body, topic, authors, institutions)
SELECT abstract_id, title, body, topic, authors, institutions FROM abstract_search_source
WHERE abstract_id NOT IN (SELECT abstract_id FROM abstract_search);
