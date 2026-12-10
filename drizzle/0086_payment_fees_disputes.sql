CREATE TABLE `payment_dispute` (
	`id` text PRIMARY KEY NOT NULL,
	`payment_id` text NOT NULL,
	`edition_id` text NOT NULL,
	`kind` text NOT NULL,
	`provider_dispute_id` text NOT NULL,
	`status` text NOT NULL,
	`stage` text,
	`reason` text,
	`outcome` text,
	`amount_cents` integer,
	`currency` text DEFAULT 'usd' NOT NULL,
	`returned_cents` integer DEFAULT 0 NOT NULL,
	`respond_by` integer,
	`resolved_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`payment_id`) REFERENCES `payment`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_payment_dispute_ref` ON `payment_dispute` (`provider_dispute_id`);--> statement-breakpoint
CREATE INDEX `ix_payment_dispute_payment` ON `payment_dispute` (`payment_id`);--> statement-breakpoint
CREATE INDEX `ix_payment_dispute_edition` ON `payment_dispute` (`edition_id`);--> statement-breakpoint
CREATE TABLE `unmatched_payment_event` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`provider_event_id` text NOT NULL,
	`event_type` text NOT NULL,
	`resource_id` text NOT NULL,
	`amount_cents` integer,
	`currency` text,
	`summary` text NOT NULL,
	`received_at` integer NOT NULL,
	`handled_at` integer,
	`handled_by_id` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_unmatched_event` ON `unmatched_payment_event` (`provider_event_id`);--> statement-breakpoint
ALTER TABLE `payment` ADD `fee_cents` integer;--> statement-breakpoint
ALTER TABLE `payment` ADD `net_cents` integer;