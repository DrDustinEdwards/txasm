CREATE TRIGGER `ck_registration_held_ins` BEFORE INSERT ON `registration` BEGIN
SELECT RAISE(ABORT, 'registration: held_by_attendee is one of 0, 1') WHERE NOT (NEW.`held_by_attendee` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_registration_held_upd` BEFORE UPDATE OF `held_by_attendee` ON `registration` BEGIN
SELECT RAISE(ABORT, 'registration: held_by_attendee is one of 0, 1') WHERE (OLD.`held_by_attendee` IS NOT NEW.`held_by_attendee`) AND NOT (NEW.`held_by_attendee` IN (0, 1));
END;
