CREATE TABLE `registration_entry` (
	`id` text PRIMARY KEY NOT NULL,
	`registration_id` text NOT NULL,
	`edition_id` text NOT NULL,
	`kind` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`currency` text DEFAULT 'usd' NOT NULL,
	`method` text,
	`payment_id` text,
	`provider_ref` text,
	`note` text,
	`from_text` text,
	`to_text` text,
	`from_total_cents` integer,
	`to_total_cents` integer,
	`actor_id` text,
	`actor_role` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`registration_id`) REFERENCES `registration`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`payment_id`) REFERENCES `payment`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `ix_registration_entry` ON `registration_entry` (`registration_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `ix_registration_entry_edition` ON `registration_entry` (`edition_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_registration_entry_ref` ON `registration_entry` (`registration_id`,`kind`,`provider_ref`);--> statement-breakpoint
ALTER TABLE `registration` ADD `balance_cents` integer;--> statement-breakpoint
ALTER TABLE `payment` ADD `refunded_cents` integer DEFAULT 0 NOT NULL;