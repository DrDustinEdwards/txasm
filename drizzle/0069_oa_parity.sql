CREATE TABLE `registration_setting` (
	`edition_id` text PRIMARY KEY NOT NULL,
	`edits_until` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `edition_certificate` (
	`edition_id` text PRIMARY KEY NOT NULL,
	`presentation_heading` text,
	`presentation_text` text,
	`award_heading` text,
	`award_text` text,
	`signer1_name` text,
	`signer1_title` text,
	`signer2_name` text,
	`signer2_title` text,
	`released_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `sent_email` (
	`id` text PRIMARY KEY NOT NULL,
	`edition_id` text,
	`kind` text NOT NULL,
	`to_email` text NOT NULL,
	`to_name` text,
	`subject` text NOT NULL,
	`outcome` text NOT NULL,
	`detail` text,
	`sent_by_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ix_sent_email_edition` ON `sent_email` (`edition_id`,`kind`,`created_at`);--> statement-breakpoint
CREATE INDEX `ix_sent_email_sender` ON `sent_email` (`sent_by_id`);--> statement-breakpoint
ALTER TABLE `registration` ADD `check_in_code` text;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_registration_check_in_code` ON `registration` (`check_in_code`);