CREATE TABLE `meeting_role` (
	`id` text PRIMARY KEY NOT NULL,
	`edition_id` text NOT NULL,
	`role` text NOT NULL,
	`person_id` text,
	`name` text NOT NULL,
	`institution` text,
	`note` text,
	`email` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `ix_meeting_role_edition` ON `meeting_role` (`edition_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `ix_meeting_role_person` ON `meeting_role` (`person_id`);--> statement-breakpoint
CREATE TABLE `membership` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`kind` text NOT NULL,
	`edition_id` text,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`registration_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`registration_id`) REFERENCES `registration`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `membership_registration_id_unique` ON `membership` (`registration_id`);--> statement-breakpoint
CREATE INDEX `ix_membership_person` ON `membership` (`person_id`);--> statement-breakpoint
CREATE INDEX `ix_membership_ends` ON `membership` (`ends_at`);