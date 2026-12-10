CREATE TRIGGER `ck_payment_refund_refunds_ins` BEFORE INSERT ON `payment_refund` BEGIN
SELECT RAISE(ABORT, 'payment_refund: amount_cents is a whole number of cents, zero or more') WHERE NOT ((typeof(NEW.`amount_cents`) = 'integer' AND NEW.`amount_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_payment_refund_refunds_upd` BEFORE UPDATE OF `amount_cents` ON `payment_refund` BEGIN
SELECT RAISE(ABORT, 'payment_refund: amount_cents is a whole number of cents, zero or more') WHERE (OLD.`amount_cents` IS NOT NEW.`amount_cents`) AND NOT ((typeof(NEW.`amount_cents`) = 'integer' AND NEW.`amount_cents` >= 0));
END;
