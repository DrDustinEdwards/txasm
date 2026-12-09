CREATE TRIGGER `ck_award_later_ins` BEFORE INSERT ON `award` BEGIN
SELECT RAISE(ABORT, 'award: for_students is one of 0, 1') WHERE NOT (NEW.`for_students` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_award_later_upd` BEFORE UPDATE OF `for_students` ON `award` BEGIN
SELECT RAISE(ABORT, 'award: for_students is one of 0, 1') WHERE (OLD.`for_students` IS NOT NEW.`for_students`) AND NOT (NEW.`for_students` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_contact_import_later_ins` BEFORE INSERT ON `contact_import` BEGIN
SELECT RAISE(ABORT, 'contact_import: role is one of submitter, presenting, coauthor') WHERE NOT (NEW.`role` IN ('submitter', 'presenting', 'coauthor'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_contact_import_later_upd` BEFORE UPDATE OF `role` ON `contact_import` BEGIN
SELECT RAISE(ABORT, 'contact_import: role is one of submitter, presenting, coauthor') WHERE (OLD.`role` IS NOT NEW.`role`) AND NOT (NEW.`role` IN ('submitter', 'presenting', 'coauthor'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_person_email_later_ins` BEFORE INSERT ON `person_email` BEGIN
SELECT RAISE(ABORT, 'person_email: source is one of record, account, imported') WHERE NOT (NEW.`source` IN ('record', 'account', 'imported'));
SELECT RAISE(ABORT, 'person_email: preferred is one of 0, 1') WHERE NOT (NEW.`preferred` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_person_email_later_upd` BEFORE UPDATE OF `source`, `preferred` ON `person_email` BEGIN
SELECT RAISE(ABORT, 'person_email: source is one of record, account, imported') WHERE (OLD.`source` IS NOT NEW.`source`) AND NOT (NEW.`source` IN ('record', 'account', 'imported'));
SELECT RAISE(ABORT, 'person_email: preferred is one of 0, 1') WHERE (OLD.`preferred` IS NOT NEW.`preferred`) AND NOT (NEW.`preferred` IN (0, 1));
END;
