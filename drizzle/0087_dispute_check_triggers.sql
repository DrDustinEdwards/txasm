CREATE TRIGGER `ck_payment_disputes_ins` BEFORE INSERT ON `payment` BEGIN
SELECT RAISE(ABORT, 'payment: fee_cents is a whole number of cents, zero or more') WHERE NOT (NEW.`fee_cents` IS NULL OR (typeof(NEW.`fee_cents`) = 'integer' AND NEW.`fee_cents` >= 0));
SELECT RAISE(ABORT, 'payment: net_cents is a whole number of cents, zero or more') WHERE NOT (NEW.`net_cents` IS NULL OR (typeof(NEW.`net_cents`) = 'integer' AND NEW.`net_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_payment_disputes_upd` BEFORE UPDATE OF `fee_cents`, `net_cents` ON `payment` BEGIN
SELECT RAISE(ABORT, 'payment: fee_cents is a whole number of cents, zero or more') WHERE (OLD.`fee_cents` IS NOT NEW.`fee_cents`) AND NOT (NEW.`fee_cents` IS NULL OR (typeof(NEW.`fee_cents`) = 'integer' AND NEW.`fee_cents` >= 0));
SELECT RAISE(ABORT, 'payment: net_cents is a whole number of cents, zero or more') WHERE (OLD.`net_cents` IS NOT NEW.`net_cents`) AND NOT (NEW.`net_cents` IS NULL OR (typeof(NEW.`net_cents`) = 'integer' AND NEW.`net_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_payment_dispute_disputes_ins` BEFORE INSERT ON `payment_dispute` BEGIN
SELECT RAISE(ABORT, 'payment_dispute: kind is one of dispute, reversal') WHERE NOT (NEW.`kind` IN ('dispute', 'reversal'));
SELECT RAISE(ABORT, 'payment_dispute: amount_cents is a whole number of cents, zero or more') WHERE NOT (NEW.`amount_cents` IS NULL OR (typeof(NEW.`amount_cents`) = 'integer' AND NEW.`amount_cents` >= 0));
SELECT RAISE(ABORT, 'payment_dispute: returned_cents is a whole number of cents, zero or more') WHERE NOT ((typeof(NEW.`returned_cents`) = 'integer' AND NEW.`returned_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_payment_dispute_disputes_upd` BEFORE UPDATE OF `kind`, `amount_cents`, `returned_cents` ON `payment_dispute` BEGIN
SELECT RAISE(ABORT, 'payment_dispute: kind is one of dispute, reversal') WHERE (OLD.`kind` IS NOT NEW.`kind`) AND NOT (NEW.`kind` IN ('dispute', 'reversal'));
SELECT RAISE(ABORT, 'payment_dispute: amount_cents is a whole number of cents, zero or more') WHERE (OLD.`amount_cents` IS NOT NEW.`amount_cents`) AND NOT (NEW.`amount_cents` IS NULL OR (typeof(NEW.`amount_cents`) = 'integer' AND NEW.`amount_cents` >= 0));
SELECT RAISE(ABORT, 'payment_dispute: returned_cents is a whole number of cents, zero or more') WHERE (OLD.`returned_cents` IS NOT NEW.`returned_cents`) AND NOT ((typeof(NEW.`returned_cents`) = 'integer' AND NEW.`returned_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_unmatched_payment_event_disputes_ins` BEFORE INSERT ON `unmatched_payment_event` BEGIN
SELECT RAISE(ABORT, 'unmatched_payment_event: provider is one of paypal, stripe') WHERE NOT (NEW.`provider` IN ('paypal', 'stripe'));
SELECT RAISE(ABORT, 'unmatched_payment_event: amount_cents is a whole number of cents, zero or more') WHERE NOT (NEW.`amount_cents` IS NULL OR (typeof(NEW.`amount_cents`) = 'integer' AND NEW.`amount_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_unmatched_payment_event_disputes_upd` BEFORE UPDATE OF `provider`, `amount_cents` ON `unmatched_payment_event` BEGIN
SELECT RAISE(ABORT, 'unmatched_payment_event: provider is one of paypal, stripe') WHERE (OLD.`provider` IS NOT NEW.`provider`) AND NOT (NEW.`provider` IN ('paypal', 'stripe'));
SELECT RAISE(ABORT, 'unmatched_payment_event: amount_cents is a whole number of cents, zero or more') WHERE (OLD.`amount_cents` IS NOT NEW.`amount_cents`) AND NOT (NEW.`amount_cents` IS NULL OR (typeof(NEW.`amount_cents`) = 'integer' AND NEW.`amount_cents` >= 0));
END;
