ALTER TABLE `platform_settings` ADD `profile_roles` text;--> statement-breakpoint
ALTER TABLE `platform_settings` ADD `active_months` integer DEFAULT 24 NOT NULL;--> statement-breakpoint
ALTER TABLE `person` ADD `slug` text;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_person_slug` ON `person` (`slug`);