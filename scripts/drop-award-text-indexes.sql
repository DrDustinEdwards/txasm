-- REVIEWED, NOT RUN. Drops three indexes on award_recipient that no query can use: person_name, institution and mentor are
-- searched with LIKE '%term%' (contains() in app/lib/data-access/awards.ts) and compared as lower(person_name), and an index
-- on the plain column serves neither. They cost a write on every recipient insert and update. ix_award_recipient_year stays
-- (the index page's min and max of year). Dropping an index is a contract change, so this is a script, not a migration.
--
-- Order (docs/cutover.md, "Foreign keys and indexes"): run once, any time after the deploy; it needs no backup because it
-- changes no rows, and CREATE INDEX statements at the bottom undo it. In the same change that runs it, delete the three
-- index() lines from app/db/people-schema.ts so drizzle-kit shows no drift once a migration is allowed to carry the drop.
DROP INDEX IF EXISTS `ix_award_recipient_person`;
--> statement-breakpoint
DROP INDEX IF EXISTS `ix_award_recipient_institution`;
--> statement-breakpoint
DROP INDEX IF EXISTS `ix_award_recipient_mentor`;
-- Undo:
-- CREATE INDEX `ix_award_recipient_person` ON `award_recipient` (`person_name`);
-- CREATE INDEX `ix_award_recipient_institution` ON `award_recipient` (`institution`);
-- CREATE INDEX `ix_award_recipient_mentor` ON `award_recipient` (`mentor`);
