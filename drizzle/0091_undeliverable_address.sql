CREATE TABLE `undeliverable_address` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`reason` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `undeliverable_address_email_unique` ON `undeliverable_address` (`email`);