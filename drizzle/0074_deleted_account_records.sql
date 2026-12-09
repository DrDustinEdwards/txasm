-- A registration records when its person's account was deleted, and the platform sets how many years after the meeting such a
-- registration keeps the name and email (the daily prune blanks them then). Both only add a column.
ALTER TABLE `platform_settings` ADD `deleted_record_years` integer DEFAULT 7 NOT NULL;--> statement-breakpoint
ALTER TABLE `registration` ADD `account_deleted_at` integer;