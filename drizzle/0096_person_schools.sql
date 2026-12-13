-- A school a person is or was at, beside the one on their record: any number, with optional years (no end year is there now).
CREATE TABLE `person_institution` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`institution` text NOT NULL,
	`from_year` integer,
	`to_year` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ix_person_institution_person` ON `person_institution` (`person_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_person_institution` ON `person_institution` (`person_id`,`institution`);