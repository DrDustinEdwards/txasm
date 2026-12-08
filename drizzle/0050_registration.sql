CREATE TABLE `registration` (
	`id` text PRIMARY KEY NOT NULL,
	`edition_id` text NOT NULL,
	`registered_by_id` text NOT NULL,
	`person_id` text,
	`category_id` text NOT NULL,
	`category_label` text NOT NULL,
	`first_name` text NOT NULL,
	`last_name` text NOT NULL,
	`email` text NOT NULL,
	`institution` text,
	`badge_name` text,
	`dietary` text,
	`access_needs` text,
	`emergency_contact` text,
	`photo_ok` integer DEFAULT true NOT NULL,
	`conduct_agreed_at` integer,
	`status` text DEFAULT 'active' NOT NULL,
	`total_cents` integer NOT NULL,
	`currency` text DEFAULT 'usd' NOT NULL,
	`payment_status` text DEFAULT 'unpaid' NOT NULL,
	`payment_method` text,
	`payment_ref` text,
	`paid_at` integer,
	`checked_in_at` integer,
	`admin_note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`registered_by_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`category_id`) REFERENCES `registration_category`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ix_registration_by` ON `registration` (`registered_by_id`);--> statement-breakpoint
CREATE INDEX `ix_registration_person` ON `registration` (`person_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_registration_email` ON `registration` (`edition_id`,`email`);--> statement-breakpoint
CREATE TABLE `registration_item` (
	`id` text PRIMARY KEY NOT NULL,
	`registration_id` text NOT NULL,
	`category_id` text NOT NULL,
	`label` text NOT NULL,
	`quantity` integer DEFAULT 1 NOT NULL,
	`amount_cents` integer NOT NULL,
	FOREIGN KEY (`registration_id`) REFERENCES `registration`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `registration_category`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ix_registration_item` ON `registration_item` (`registration_id`);--> statement-breakpoint
ALTER TABLE `registration_category` ADD `kind` text DEFAULT 'attendance' NOT NULL;--> statement-breakpoint
ALTER TABLE `registration_category` ADD `description` text;--> statement-breakpoint
ALTER TABLE `registration_category` ADD `early_amount_cents` integer;--> statement-breakpoint
ALTER TABLE `registration_category` ADD `early_until` integer;--> statement-breakpoint
ALTER TABLE `registration_category` ADD `capacity` integer;--> statement-breakpoint
CREATE INDEX `ix_reg_category_edition` ON `registration_category` (`edition_id`);