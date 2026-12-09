CREATE TABLE `contact_import` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`batch` text NOT NULL,
	`event_label` text NOT NULL,
	`edition_id` text,
	`submission_ref` text,
	`role` text NOT NULL,
	`given_name` text NOT NULL,
	`family_name` text NOT NULL,
	`email` text NOT NULL,
	`institution` text,
	`abstract_title` text NOT NULL,
	`created_at` integer DEFAULT (CAST(strftime('%s','now') AS INTEGER) * 1000) NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `ix_contact_import_batch` ON `contact_import` (`batch`);--> statement-breakpoint
CREATE INDEX `ix_contact_import_edition` ON `contact_import` (`edition_id`);--> statement-breakpoint
CREATE TABLE `person_email_token` (
	`id` text PRIMARY KEY NOT NULL,
	`person_email_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`used_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`person_email_id`) REFERENCES `person_email`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `person_email_token_token_hash_unique` ON `person_email_token` (`token_hash`);--> statement-breakpoint
CREATE INDEX `ix_person_email_token_email` ON `person_email_token` (`person_email_id`);--> statement-breakpoint
ALTER TABLE `person_email` ADD `source` text DEFAULT 'record' NOT NULL;--> statement-breakpoint
ALTER TABLE `person_email` ADD `last_used_at` integer;--> statement-breakpoint
ALTER TABLE `person_email` ADD `preferred` integer DEFAULT false NOT NULL;