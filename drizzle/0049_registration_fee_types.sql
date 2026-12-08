-- contract: registration_category has no rows in production (checked 2026-12-08) and only the admin fee screen read `key`; fee types are now free-form.
DROP INDEX `uq_reg_category`;--> statement-breakpoint
ALTER TABLE `registration_category` DROP COLUMN `key`;