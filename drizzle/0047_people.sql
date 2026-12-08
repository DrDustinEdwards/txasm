CREATE TABLE `person` (
	`id` text PRIMARY KEY NOT NULL,
	`display_name` text NOT NULL,
	`given_name` text,
	`family_name` text,
	`institution` text,
	`orcid` text,
	`hidden` integer DEFAULT false NOT NULL,
	`merged_into_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`merged_into_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `ix_person_merged_into` ON `person` (`merged_into_id`);--> statement-breakpoint
CREATE TABLE `person_email` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`email` text NOT NULL,
	`verified` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `person_email_email_unique` ON `person_email` (`email`);--> statement-breakpoint
CREATE INDEX `ix_person_email_person` ON `person_email` (`person_id`);--> statement-breakpoint
CREATE TABLE `person_name` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`name` text NOT NULL,
	`normalized` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ix_person_name_normalized` ON `person_name` (`normalized`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_person_name` ON `person_name` (`person_id`,`normalized`);--> statement-breakpoint
ALTER TABLE `award_recipient` ADD `person_id` text REFERENCES person(id);--> statement-breakpoint
ALTER TABLE `award_recipient` ADD `mentor_person_id` text REFERENCES person(id);--> statement-breakpoint
CREATE INDEX `ix_award_recipient_person_id` ON `award_recipient` (`person_id`);--> statement-breakpoint
CREATE INDEX `ix_award_recipient_mentor_person` ON `award_recipient` (`mentor_person_id`);--> statement-breakpoint
ALTER TABLE `branch_officer` ADD `person_id` text REFERENCES person(id);--> statement-breakpoint
CREATE INDEX `ix_branch_officer_person` ON `branch_officer` (`person_id`);