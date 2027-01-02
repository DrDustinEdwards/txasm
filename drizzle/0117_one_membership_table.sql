-- contract: folds member_list_entry into membership (a third kind, "list"): rebuilds membership, copies every row of both tables with its id, then drops both old tables; a person applies this one after a backup.
CREATE TABLE `__new_membership` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`person_id` text,
	`kind` text NOT NULL,
	`edition_id` text,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`registration_id` text,
	`batch` text,
	`given_name` text,
	`family_name` text,
	`email` text,
	`category` text,
	`affiliation` text,
	`email_added` integer DEFAULT false NOT NULL,
	`person_created` integer DEFAULT false NOT NULL,
	`spelling_added` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (CAST(strftime('%s','now') AS INTEGER) * 1000) NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`registration_id`) REFERENCES `registration`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_membership` (`id`, `person_id`, `kind`, `edition_id`, `starts_at`, `ends_at`, `registration_id`, `created_at`) SELECT `id`, `person_id`, `kind`, `edition_id`, `starts_at`, `ends_at`, `registration_id`, `created_at` FROM `membership`;--> statement-breakpoint
INSERT INTO `__new_membership` (`id`, `person_id`, `kind`, `starts_at`, `ends_at`, `batch`, `given_name`, `family_name`, `email`, `category`, `affiliation`, `email_added`, `person_created`, `spelling_added`, `created_at`) SELECT `id`, `person_id`, 'list', `starts_at`, `ends_at`, `batch`, `given_name`, `family_name`, `email`, `category`, `affiliation`, `email_added`, `person_created`, `spelling_added`, `created_at` FROM `member_list_entry`;--> statement-breakpoint
DROP TABLE `member_list_entry`;--> statement-breakpoint
DROP TABLE `membership`;--> statement-breakpoint
ALTER TABLE `__new_membership` RENAME TO `membership`;--> statement-breakpoint
CREATE UNIQUE INDEX `membership_registration_id_unique` ON `membership` (`registration_id`);--> statement-breakpoint
CREATE INDEX `ix_membership_person` ON `membership` (`person_id`);--> statement-breakpoint
CREATE INDEX `ix_membership_ends` ON `membership` (`ends_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_membership_list` ON `membership` (`batch`,`email`);--> statement-breakpoint
-- A deleted person takes their registration and dues rows (the foreign key can do only one thing for the table, and it
-- leaves a list line waiting).
CREATE TRIGGER `person_membership_del` BEFORE DELETE ON `person` BEGIN
DELETE FROM `membership` WHERE `person_id` = OLD.`id` AND `kind` <> 'list';
END;--> statement-breakpoint
CREATE TRIGGER `ck_membership_ins` BEFORE INSERT ON `membership` BEGIN
SELECT RAISE(ABORT, 'membership: kind is one of registration, dues, list') WHERE NOT (NEW.`kind` IN ('registration', 'dues', 'list'));
SELECT RAISE(ABORT, 'membership: email_added is one of 0, 1') WHERE NOT (NEW.`email_added` IN (0, 1));
SELECT RAISE(ABORT, 'membership: person_created is one of 0, 1') WHERE NOT (NEW.`person_created` IN (0, 1));
SELECT RAISE(ABORT, 'membership: spelling_added is one of 0, 1') WHERE NOT (NEW.`spelling_added` IN (0, 1));
SELECT RAISE(ABORT, 'membership: only a line of the membership list can lack a person') WHERE NOT (NEW.kind = 'list' OR NEW.person_id IS NOT NULL);
SELECT RAISE(ABORT, 'membership: a line of the membership list has its batch, names and address') WHERE NOT (NEW.kind <> 'list' OR (NEW.batch IS NOT NULL AND NEW.given_name IS NOT NULL AND NEW.family_name IS NOT NULL AND NEW.email IS NOT NULL));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_membership_upd` BEFORE UPDATE OF `kind`, `email_added`, `person_created`, `spelling_added`, `person_id`, `batch`, `given_name`, `family_name`, `email` ON `membership` BEGIN
SELECT RAISE(ABORT, 'membership: kind is one of registration, dues, list') WHERE (OLD.`kind` IS NOT NEW.`kind`) AND NOT (NEW.`kind` IN ('registration', 'dues', 'list'));
SELECT RAISE(ABORT, 'membership: email_added is one of 0, 1') WHERE (OLD.`email_added` IS NOT NEW.`email_added`) AND NOT (NEW.`email_added` IN (0, 1));
SELECT RAISE(ABORT, 'membership: person_created is one of 0, 1') WHERE (OLD.`person_created` IS NOT NEW.`person_created`) AND NOT (NEW.`person_created` IN (0, 1));
SELECT RAISE(ABORT, 'membership: spelling_added is one of 0, 1') WHERE (OLD.`spelling_added` IS NOT NEW.`spelling_added`) AND NOT (NEW.`spelling_added` IN (0, 1));
SELECT RAISE(ABORT, 'membership: only a line of the membership list can lack a person') WHERE (OLD.`kind` IS NOT NEW.`kind` OR OLD.`person_id` IS NOT NEW.`person_id`) AND NOT (NEW.kind = 'list' OR NEW.person_id IS NOT NULL);
SELECT RAISE(ABORT, 'membership: a line of the membership list has its batch, names and address') WHERE (OLD.`kind` IS NOT NEW.`kind` OR OLD.`batch` IS NOT NEW.`batch` OR OLD.`given_name` IS NOT NEW.`given_name` OR OLD.`family_name` IS NOT NEW.`family_name` OR OLD.`email` IS NOT NEW.`email`) AND NOT (NEW.kind <> 'list' OR (NEW.batch IS NOT NULL AND NEW.given_name IS NOT NULL AND NEW.family_name IS NOT NULL AND NEW.email IS NOT NULL));
END;
