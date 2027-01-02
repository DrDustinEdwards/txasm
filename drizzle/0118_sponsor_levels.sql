ALTER TABLE `registration_category` ADD `sponsor` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE TRIGGER `ck_registration_category_sponsor_ins` BEFORE INSERT ON `registration_category` BEGIN
SELECT RAISE(ABORT, 'registration_category: sponsor is one of 0, 1') WHERE NOT (NEW.`sponsor` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_registration_category_sponsor_upd` BEFORE UPDATE OF `sponsor` ON `registration_category` BEGIN
SELECT RAISE(ABORT, 'registration_category: sponsor is one of 0, 1') WHERE (OLD.`sponsor` IS NOT NEW.`sponsor`) AND NOT (NEW.`sponsor` IN (0, 1));
END;
