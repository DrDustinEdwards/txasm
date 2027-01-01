-- contract: drops platform_settings.profile_roles, conduct_text and conduct_url, which no page reads; a person applies this one.
ALTER TABLE `platform_settings` DROP COLUMN `profile_roles`;--> statement-breakpoint
ALTER TABLE `platform_settings` DROP COLUMN `conduct_text`;--> statement-breakpoint
ALTER TABLE `platform_settings` DROP COLUMN `conduct_url`;