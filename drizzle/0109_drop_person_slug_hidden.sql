-- contract: drops person.slug and hidden with their index and the check triggers on hidden; the pages at /people/<slug> they served are gone; a person applies this one.
DROP TRIGGER `ck_person_ins`;--> statement-breakpoint
DROP TRIGGER `ck_person_upd`;--> statement-breakpoint
DROP INDEX `uq_person_slug`;--> statement-breakpoint
ALTER TABLE `person` DROP COLUMN `slug`;--> statement-breakpoint
ALTER TABLE `person` DROP COLUMN `hidden`;