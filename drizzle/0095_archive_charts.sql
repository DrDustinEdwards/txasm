-- Whether the public Meetings page draws its chart of accepted abstracts per meeting, and the check triggers for the
-- new column (scripts/db-constraints.ts --charts).
ALTER TABLE `platform_settings` ADD `show_archive_charts` integer DEFAULT true NOT NULL;--> statement-breakpoint
CREATE TRIGGER `ck_platform_settings_charts_ins` BEFORE INSERT ON `platform_settings` BEGIN
SELECT RAISE(ABORT, 'platform_settings: show_archive_charts is one of 0, 1') WHERE NOT (NEW.`show_archive_charts` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_platform_settings_charts_upd` BEFORE UPDATE OF `show_archive_charts` ON `platform_settings` BEGIN
SELECT RAISE(ABORT, 'platform_settings: show_archive_charts is one of 0, 1') WHERE (OLD.`show_archive_charts` IS NOT NEW.`show_archive_charts`) AND NOT (NEW.`show_archive_charts` IN (0, 1));
END;
