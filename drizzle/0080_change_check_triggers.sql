CREATE TRIGGER `ck_registration_paid_ins` BEFORE INSERT ON `registration` BEGIN
SELECT RAISE(ABORT, 'registration: paid_cents is a whole number of cents, zero or more') WHERE NOT (NEW.`paid_cents` IS NULL OR (typeof(NEW.`paid_cents`) = 'integer' AND NEW.`paid_cents` >= 0));
SELECT RAISE(ABORT, 'registration: refund_due_cents is a whole number of cents, zero or more') WHERE NOT ((typeof(NEW.`refund_due_cents`) = 'integer' AND NEW.`refund_due_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_registration_paid_upd` BEFORE UPDATE OF `paid_cents`, `refund_due_cents` ON `registration` BEGIN
SELECT RAISE(ABORT, 'registration: paid_cents is a whole number of cents, zero or more') WHERE (OLD.`paid_cents` IS NOT NEW.`paid_cents`) AND NOT (NEW.`paid_cents` IS NULL OR (typeof(NEW.`paid_cents`) = 'integer' AND NEW.`paid_cents` >= 0));
SELECT RAISE(ABORT, 'registration: refund_due_cents is a whole number of cents, zero or more') WHERE (OLD.`refund_due_cents` IS NOT NEW.`refund_due_cents`) AND NOT ((typeof(NEW.`refund_due_cents`) = 'integer' AND NEW.`refund_due_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_registration_change_paid_ins` BEFORE INSERT ON `registration_change` BEGIN
SELECT RAISE(ABORT, 'registration_change: kind is one of type, person, refund') WHERE NOT (NEW.`kind` IN ('type', 'person', 'refund'));
SELECT RAISE(ABORT, 'registration_change: changed_by is one of registrant, organizer') WHERE NOT (NEW.`changed_by` IN ('registrant', 'organizer'));
SELECT RAISE(ABORT, 'registration_change: from_total_cents is a whole number of cents, zero or more') WHERE NOT ((typeof(NEW.`from_total_cents`) = 'integer' AND NEW.`from_total_cents` >= 0));
SELECT RAISE(ABORT, 'registration_change: to_total_cents is a whole number of cents, zero or more') WHERE NOT ((typeof(NEW.`to_total_cents`) = 'integer' AND NEW.`to_total_cents` >= 0));
SELECT RAISE(ABORT, 'registration_change: paid_cents is a whole number of cents, zero or more') WHERE NOT ((typeof(NEW.`paid_cents`) = 'integer' AND NEW.`paid_cents` >= 0));
SELECT RAISE(ABORT, 'registration_change: refund_due_cents is a whole number of cents, zero or more') WHERE NOT ((typeof(NEW.`refund_due_cents`) = 'integer' AND NEW.`refund_due_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_registration_change_paid_upd` BEFORE UPDATE OF `kind`, `changed_by`, `from_total_cents`, `to_total_cents`, `paid_cents`, `refund_due_cents` ON `registration_change` BEGIN
SELECT RAISE(ABORT, 'registration_change: kind is one of type, person, refund') WHERE (OLD.`kind` IS NOT NEW.`kind`) AND NOT (NEW.`kind` IN ('type', 'person', 'refund'));
SELECT RAISE(ABORT, 'registration_change: changed_by is one of registrant, organizer') WHERE (OLD.`changed_by` IS NOT NEW.`changed_by`) AND NOT (NEW.`changed_by` IN ('registrant', 'organizer'));
SELECT RAISE(ABORT, 'registration_change: from_total_cents is a whole number of cents, zero or more') WHERE (OLD.`from_total_cents` IS NOT NEW.`from_total_cents`) AND NOT ((typeof(NEW.`from_total_cents`) = 'integer' AND NEW.`from_total_cents` >= 0));
SELECT RAISE(ABORT, 'registration_change: to_total_cents is a whole number of cents, zero or more') WHERE (OLD.`to_total_cents` IS NOT NEW.`to_total_cents`) AND NOT ((typeof(NEW.`to_total_cents`) = 'integer' AND NEW.`to_total_cents` >= 0));
SELECT RAISE(ABORT, 'registration_change: paid_cents is a whole number of cents, zero or more') WHERE (OLD.`paid_cents` IS NOT NEW.`paid_cents`) AND NOT ((typeof(NEW.`paid_cents`) = 'integer' AND NEW.`paid_cents` >= 0));
SELECT RAISE(ABORT, 'registration_change: refund_due_cents is a whole number of cents, zero or more') WHERE (OLD.`refund_due_cents` IS NOT NEW.`refund_due_cents`) AND NOT ((typeof(NEW.`refund_due_cents`) = 'integer' AND NEW.`refund_due_cents` >= 0));
END;
