-- contract: drops registration.conduct_agreed_at and refund_policy_agreed_at (no agreement is asked for) and admin_note (only ever set to null); a person applies this one.
ALTER TABLE `registration` DROP COLUMN `conduct_agreed_at`;--> statement-breakpoint
ALTER TABLE `registration` DROP COLUMN `refund_policy_agreed_at`;--> statement-breakpoint
ALTER TABLE `registration` DROP COLUMN `admin_note`;