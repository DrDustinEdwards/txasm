CREATE TRIGGER `ck_payment_paid_ins` BEFORE INSERT ON `payment` BEGIN
SELECT RAISE(ABORT, 'payment: refunded_cents is a whole number of cents, zero or more') WHERE NOT ((typeof(NEW.`refunded_cents`) = 'integer' AND NEW.`refunded_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_payment_paid_upd` BEFORE UPDATE OF `refunded_cents` ON `payment` BEGIN
SELECT RAISE(ABORT, 'payment: refunded_cents is a whole number of cents, zero or more') WHERE (OLD.`refunded_cents` IS NOT NEW.`refunded_cents`) AND NOT ((typeof(NEW.`refunded_cents`) = 'integer' AND NEW.`refunded_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_registration_paid_ins` BEFORE INSERT ON `registration` BEGIN
SELECT RAISE(ABORT, 'registration: balance_cents is a whole number of cents, or none') WHERE NOT (NEW.balance_cents IS NULL OR typeof(NEW.balance_cents) = 'integer');
END;
--> statement-breakpoint
CREATE TRIGGER `ck_registration_paid_upd` BEFORE UPDATE OF `balance_cents` ON `registration` BEGIN
SELECT RAISE(ABORT, 'registration: balance_cents is a whole number of cents, or none') WHERE (OLD.`balance_cents` IS NOT NEW.`balance_cents`) AND NOT (NEW.balance_cents IS NULL OR typeof(NEW.balance_cents) = 'integer');
END;
--> statement-breakpoint
CREATE TRIGGER `ck_registration_entry_paid_ins` BEFORE INSERT ON `registration_entry` BEGIN
SELECT RAISE(ABORT, 'registration_entry: kind is one of charge, adjustment, payment, refund, waiver, kept, transfer') WHERE NOT (NEW.`kind` IN ('charge', 'adjustment', 'payment', 'refund', 'waiver', 'kept', 'transfer'));
SELECT RAISE(ABORT, 'registration_entry: method is one of card, paypal, check, invoice, other') WHERE NOT (NEW.`method` IS NULL OR NEW.`method` IN ('card', 'paypal', 'check', 'invoice', 'other'));
SELECT RAISE(ABORT, 'registration_entry: actor_role is one of registrant, organizer') WHERE NOT (NEW.`actor_role` IS NULL OR NEW.`actor_role` IN ('registrant', 'organizer'));
SELECT RAISE(ABORT, 'registration_entry: amount_cents is a whole number of cents') WHERE NOT (typeof(NEW.amount_cents) = 'integer');
END;
--> statement-breakpoint
CREATE TRIGGER `ck_registration_entry_paid_upd` BEFORE UPDATE OF `kind`, `method`, `actor_role`, `amount_cents` ON `registration_entry` BEGIN
SELECT RAISE(ABORT, 'registration_entry: kind is one of charge, adjustment, payment, refund, waiver, kept, transfer') WHERE (OLD.`kind` IS NOT NEW.`kind`) AND NOT (NEW.`kind` IN ('charge', 'adjustment', 'payment', 'refund', 'waiver', 'kept', 'transfer'));
SELECT RAISE(ABORT, 'registration_entry: method is one of card, paypal, check, invoice, other') WHERE (OLD.`method` IS NOT NEW.`method`) AND NOT (NEW.`method` IS NULL OR NEW.`method` IN ('card', 'paypal', 'check', 'invoice', 'other'));
SELECT RAISE(ABORT, 'registration_entry: actor_role is one of registrant, organizer') WHERE (OLD.`actor_role` IS NOT NEW.`actor_role`) AND NOT (NEW.`actor_role` IS NULL OR NEW.`actor_role` IN ('registrant', 'organizer'));
SELECT RAISE(ABORT, 'registration_entry: amount_cents is a whole number of cents') WHERE (OLD.`amount_cents` IS NOT NEW.`amount_cents`) AND NOT (typeof(NEW.amount_cents) = 'integer');
END;
