CREATE TABLE `officer_access` (
	`id` text PRIMARY KEY NOT NULL,
	`officer_id` text NOT NULL,
	`user_id` text NOT NULL,
	`areas` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`officer_id`) REFERENCES `branch_officer`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ix_officer_access_user` ON `officer_access` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_officer_access_officer` ON `officer_access` (`officer_id`);