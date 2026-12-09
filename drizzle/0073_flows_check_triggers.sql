CREATE TRIGGER `ck_edition_flows_ins` BEFORE INSERT ON `edition` BEGIN
SELECT RAISE(ABORT, 'edition: hide_authors_from_reviewers is one of 0, 1') WHERE NOT (NEW.`hide_authors_from_reviewers` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_edition_flows_upd` BEFORE UPDATE OF `hide_authors_from_reviewers` ON `edition` BEGIN
SELECT RAISE(ABORT, 'edition: hide_authors_from_reviewers is one of 0, 1') WHERE (OLD.`hide_authors_from_reviewers` IS NOT NEW.`hide_authors_from_reviewers`) AND NOT (NEW.`hide_authors_from_reviewers` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_platform_settings_flows_ins` BEFORE INSERT ON `platform_settings` BEGIN
SELECT RAISE(ABORT, 'platform_settings: refunds_end_at_early_deadline is one of 0, 1') WHERE NOT (NEW.`refunds_end_at_early_deadline` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_platform_settings_flows_upd` BEFORE UPDATE OF `refunds_end_at_early_deadline` ON `platform_settings` BEGIN
SELECT RAISE(ABORT, 'platform_settings: refunds_end_at_early_deadline is one of 0, 1') WHERE (OLD.`refunds_end_at_early_deadline` IS NOT NEW.`refunds_end_at_early_deadline`) AND NOT (NEW.`refunds_end_at_early_deadline` IN (0, 1));
END;
