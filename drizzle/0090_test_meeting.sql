ALTER TABLE `edition` ADD `is_test` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `edition` ADD `test_token` text;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_edition_test_token` ON `edition` (`test_token`);--> statement-breakpoint
ALTER TABLE `registration_category` ADD `real_payment` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `payment` ADD `is_test` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `payment` ADD `pretend` integer DEFAULT false NOT NULL;
--> statement-breakpoint
CREATE TRIGGER `ck_edition_test_meeting_ins` BEFORE INSERT ON `edition` BEGIN
SELECT RAISE(ABORT, 'edition: is_test is one of 0, 1') WHERE NOT (NEW.`is_test` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_edition_test_meeting_upd` BEFORE UPDATE OF `is_test` ON `edition` BEGIN
SELECT RAISE(ABORT, 'edition: is_test is one of 0, 1') WHERE (OLD.`is_test` IS NOT NEW.`is_test`) AND NOT (NEW.`is_test` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_payment_test_meeting_ins` BEFORE INSERT ON `payment` BEGIN
SELECT RAISE(ABORT, 'payment: is_test is one of 0, 1') WHERE NOT (NEW.`is_test` IN (0, 1));
SELECT RAISE(ABORT, 'payment: pretend is one of 0, 1') WHERE NOT (NEW.`pretend` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_payment_test_meeting_upd` BEFORE UPDATE OF `is_test`, `pretend` ON `payment` BEGIN
SELECT RAISE(ABORT, 'payment: is_test is one of 0, 1') WHERE (OLD.`is_test` IS NOT NEW.`is_test`) AND NOT (NEW.`is_test` IN (0, 1));
SELECT RAISE(ABORT, 'payment: pretend is one of 0, 1') WHERE (OLD.`pretend` IS NOT NEW.`pretend`) AND NOT (NEW.`pretend` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_registration_category_test_meeting_ins` BEFORE INSERT ON `registration_category` BEGIN
SELECT RAISE(ABORT, 'registration_category: real_payment is one of 0, 1') WHERE NOT (NEW.`real_payment` IN (0, 1));
SELECT RAISE(ABORT, 'registration_category: a Real Payment fee belongs to a test meeting') WHERE NOT (NEW.real_payment = 0 OR EXISTS (SELECT 1 FROM edition WHERE id = NEW.edition_id AND is_test = 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_registration_category_test_meeting_upd` BEFORE UPDATE OF `real_payment`, `edition_id` ON `registration_category` BEGIN
SELECT RAISE(ABORT, 'registration_category: real_payment is one of 0, 1') WHERE (OLD.`real_payment` IS NOT NEW.`real_payment`) AND NOT (NEW.`real_payment` IN (0, 1));
SELECT RAISE(ABORT, 'registration_category: a Real Payment fee belongs to a test meeting') WHERE (OLD.`real_payment` IS NOT NEW.`real_payment` OR OLD.`edition_id` IS NOT NEW.`edition_id`) AND NOT (NEW.real_payment = 0 OR EXISTS (SELECT 1 FROM edition WHERE id = NEW.edition_id AND is_test = 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_edition_stays_test` BEFORE UPDATE OF `is_test` ON `edition` WHEN OLD.`is_test` = 1 AND NEW.`is_test` = 0 BEGIN
SELECT RAISE(ABORT, 'edition: a test meeting never becomes a real meeting');
END;
