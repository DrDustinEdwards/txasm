-- contract: drops payment.refunded_at, which is written and never read; a person applies this one.
ALTER TABLE `payment` DROP COLUMN `refunded_at`;