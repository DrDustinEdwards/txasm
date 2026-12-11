CREATE TABLE `member_list_entry` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`batch` text NOT NULL,
	`given_name` text NOT NULL,
	`family_name` text NOT NULL,
	`email` text NOT NULL,
	`category` text,
	`affiliation` text,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`person_id` text,
	`email_added` integer DEFAULT false NOT NULL,
	`person_created` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (CAST(strftime('%s','now') AS INTEGER) * 1000) NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_member_list_entry` ON `member_list_entry` (`batch`,`email`);--> statement-breakpoint
CREATE INDEX `ix_member_list_entry_person` ON `member_list_entry` (`person_id`);
--> statement-breakpoint
CREATE TRIGGER `ck_member_list_entry_member_list_ins` BEFORE INSERT ON `member_list_entry` BEGIN
SELECT RAISE(ABORT, 'member_list_entry: email_added is one of 0, 1') WHERE NOT (NEW.`email_added` IN (0, 1));
SELECT RAISE(ABORT, 'member_list_entry: person_created is one of 0, 1') WHERE NOT (NEW.`person_created` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_member_list_entry_member_list_upd` BEFORE UPDATE OF `email_added`, `person_created` ON `member_list_entry` BEGIN
SELECT RAISE(ABORT, 'member_list_entry: email_added is one of 0, 1') WHERE (OLD.`email_added` IS NOT NEW.`email_added`) AND NOT (NEW.`email_added` IN (0, 1));
SELECT RAISE(ABORT, 'member_list_entry: person_created is one of 0, 1') WHERE (OLD.`person_created` IS NOT NEW.`person_created`) AND NOT (NEW.`person_created` IN (0, 1));
END;
