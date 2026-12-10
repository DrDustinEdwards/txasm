CREATE TABLE `edition_badge_setting` (
	`edition_id` text PRIMARY KEY NOT NULL,
	`sheet` text NOT NULL,
	`offset_x` integer DEFAULT 0 NOT NULL,
	`offset_y` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `registration` ADD `badge_printed_at` integer;