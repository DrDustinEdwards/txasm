CREATE TABLE `registration_change` (
	`id` text PRIMARY KEY NOT NULL,
	`registration_id` text NOT NULL,
	`edition_id` text NOT NULL,
	`kind` text NOT NULL,
	`changed_by_id` text NOT NULL,
	`changed_by` text NOT NULL,
	`from_text` text NOT NULL,
	`to_text` text NOT NULL,
	`from_total_cents` integer NOT NULL,
	`to_total_cents` integer NOT NULL,
	`paid_cents` integer NOT NULL,
	`refund_due_cents` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`registration_id`) REFERENCES `registration`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ix_registration_change` ON `registration_change` (`registration_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `registration` ADD `paid_cents` integer;--> statement-breakpoint
ALTER TABLE `registration` ADD `refund_due_cents` integer DEFAULT 0 NOT NULL;