CREATE TABLE `payment` (
	`id` text PRIMARY KEY NOT NULL,
	`edition_id` text NOT NULL,
	`payer_id` text NOT NULL,
	`provider` text NOT NULL,
	`provider_order_id` text NOT NULL,
	`provider_capture_id` text,
	`amount_cents` integer NOT NULL,
	`currency` text DEFAULT 'usd' NOT NULL,
	`status` text DEFAULT 'created' NOT NULL,
	`completed_at` integer,
	`refunded_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`payer_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_payment_order` ON `payment` (`provider_order_id`);--> statement-breakpoint
CREATE INDEX `ix_payment_payer` ON `payment` (`payer_id`,`edition_id`);--> statement-breakpoint
CREATE INDEX `ix_payment_capture` ON `payment` (`provider_capture_id`);--> statement-breakpoint
CREATE TABLE `payment_registration` (
	`payment_id` text NOT NULL,
	`registration_id` text NOT NULL,
	`amount_cents` integer NOT NULL,
	PRIMARY KEY(`payment_id`, `registration_id`),
	FOREIGN KEY (`payment_id`) REFERENCES `payment`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`registration_id`) REFERENCES `registration`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ix_payment_registration` ON `payment_registration` (`registration_id`);