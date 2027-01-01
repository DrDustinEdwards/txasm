ALTER TABLE `platform_settings` ADD `time_zone` text DEFAULT 'America/Chicago' NOT NULL;--> statement-breakpoint
ALTER TABLE `platform_settings` ADD `parent_org_name` text DEFAULT 'American Society for Microbiology' NOT NULL;--> statement-breakpoint
ALTER TABLE `platform_settings` ADD `parent_org_url` text DEFAULT 'https://asm.org' NOT NULL;--> statement-breakpoint
ALTER TABLE `platform_settings` ADD `state_name` text DEFAULT 'Texas' NOT NULL;--> statement-breakpoint
ALTER TABLE `platform_settings` ADD `state_code` text DEFAULT 'TX' NOT NULL;