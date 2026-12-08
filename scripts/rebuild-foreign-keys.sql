-- REVIEWED, NOT RUN. Makes the live foreign keys the ones schema.ts declares (tests/foreign-keys.test.ts lists the differences).
-- These four columns were added to existing tables with `ADD COLUMN ... REFERENCES`, which SQLite creates with no ON DELETE
-- action; the schema says ON DELETE SET NULL. SQLite cannot change a foreign key in place, so each table is rebuilt (copied into
-- a new table, the old one dropped, the new one renamed), the way drizzle/0043_decision_checks.sql did. Rebuilding is a contract
-- change, so it is a script Dustin runs by hand, not a migration (devkit-migrations would block the deploy).
--
-- Until it runs nothing is wrong: the access layer clears these columns itself before it deletes the row they point at (for
-- example speakers-sponsors.ts before it deletes an invited speaker). The script only makes the database do it too.
--
-- Order (docs/cutover.md, "Foreign keys and indexes"):
--   1. A d1-dump backup, and note its name.
--   2. Read the row counts of author, award_recipient, branch_officer, program_item and author_affiliation.
--   3. Run this file once, in this one order: npx wrangler d1 execute <the txasm database> --remote --file scripts/rebuild-foreign-keys.sql
--      foreign_keys is switched off inside the file and back on at its end, as drizzle/0043_decision_checks.sql did. Each
--      table keeps its indexes and its triggers (the search triggers on author, the ck_ triggers of 0061).
--   4. Read the same counts: they must not change. Then PRAGMA foreign_key_check must list nothing.
--   5. Empty the ALLOWED list in tests/foreign-keys.test.ts in the next change. A fresh database built from the migrations
--      still has the old keys; fold the new DDL into a migration only when a rebuild is allowed to ship.
PRAGMA foreign_keys=OFF;
--> statement-breakpoint
-- author
CREATE TABLE `__new_author` (
	`id` text PRIMARY KEY NOT NULL,
	`abstract_id` text NOT NULL,
	`user_id` text,
	`first_name` text NOT NULL,
	`last_name` text NOT NULL,
	`email` text,
	`ordinal` integer NOT NULL,
	`is_presenting` integer DEFAULT false NOT NULL,
	`is_corresponding` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`person_id` text,
	FOREIGN KEY (`abstract_id`) REFERENCES `abstract`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_author`(`id`, `abstract_id`, `user_id`, `first_name`, `last_name`, `email`, `ordinal`, `is_presenting`, `is_corresponding`, `created_at`, `person_id`) SELECT `id`, `abstract_id`, `user_id`, `first_name`, `last_name`, `email`, `ordinal`, `is_presenting`, `is_corresponding`, `created_at`, `person_id` FROM `author`;
--> statement-breakpoint
DROP TABLE `author`;
--> statement-breakpoint
ALTER TABLE `__new_author` RENAME TO `author`;
--> statement-breakpoint
CREATE INDEX `ix_author_abstract` ON `author` (`abstract_id`);
--> statement-breakpoint
CREATE INDEX `ix_author_person` ON `author` (`person_id`);
--> statement-breakpoint
CREATE INDEX `ix_author_user` ON `author` (`user_id`);
--> statement-breakpoint
CREATE TRIGGER abstract_search_author_ai AFTER INSERT ON author BEGIN
	INSERT INTO abstract_search (abstract_id, title, body, topic, authors, institutions)
	SELECT abstract_id, title, body, topic, authors, institutions FROM abstract_search_source WHERE abstract_id = new.abstract_id
	ON CONFLICT (abstract_id) DO UPDATE SET title = excluded.title, body = excluded.body, topic = excluded.topic, authors = excluded.authors, institutions = excluded.institutions;
END;
--> statement-breakpoint
CREATE TRIGGER abstract_search_author_au AFTER UPDATE OF first_name, last_name, abstract_id ON author BEGIN
	INSERT INTO abstract_search (abstract_id, title, body, topic, authors, institutions)
	SELECT abstract_id, title, body, topic, authors, institutions FROM abstract_search_source WHERE abstract_id = new.abstract_id
	ON CONFLICT (abstract_id) DO UPDATE SET title = excluded.title, body = excluded.body, topic = excluded.topic, authors = excluded.authors, institutions = excluded.institutions;
END;
--> statement-breakpoint
CREATE TRIGGER abstract_search_author_ad AFTER DELETE ON author BEGIN
	INSERT INTO abstract_search (abstract_id, title, body, topic, authors, institutions)
	SELECT abstract_id, title, body, topic, authors, institutions FROM abstract_search_source WHERE abstract_id = old.abstract_id
	ON CONFLICT (abstract_id) DO UPDATE SET title = excluded.title, body = excluded.body, topic = excluded.topic, authors = excluded.authors, institutions = excluded.institutions;
END;
--> statement-breakpoint
CREATE TRIGGER `ck_author_ins` BEFORE INSERT ON `author` BEGIN
SELECT RAISE(ABORT, 'author: is_presenting is one of 0, 1') WHERE NOT (NEW.`is_presenting` IN (0, 1));
SELECT RAISE(ABORT, 'author: is_corresponding is one of 0, 1') WHERE NOT (NEW.`is_corresponding` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_author_upd` BEFORE UPDATE OF `is_presenting`, `is_corresponding` ON `author` BEGIN
SELECT RAISE(ABORT, 'author: is_presenting is one of 0, 1') WHERE (OLD.`is_presenting` IS NOT NEW.`is_presenting`) AND NOT (NEW.`is_presenting` IN (0, 1));
SELECT RAISE(ABORT, 'author: is_corresponding is one of 0, 1') WHERE (OLD.`is_corresponding` IS NOT NEW.`is_corresponding`) AND NOT (NEW.`is_corresponding` IN (0, 1));
END;
--> statement-breakpoint
-- award_recipient
CREATE TABLE `__new_award_recipient` (
	`id` text PRIMARY KEY NOT NULL,
	`award_id` text NOT NULL,
	`edition_id` text,
	`year` text NOT NULL,
	`category` text,
	`placement` text,
	`person_name` text NOT NULL,
	`institution` text,
	`mentor` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`person_id` text,
	`mentor_person_id` text,
	`abstract_id` text,
	FOREIGN KEY (`award_id`) REFERENCES `award`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`mentor_person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`abstract_id`) REFERENCES `abstract`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_award_recipient`(`id`, `award_id`, `edition_id`, `year`, `category`, `placement`, `person_name`, `institution`, `mentor`, `sort_order`, `created_at`, `updated_at`, `person_id`, `mentor_person_id`, `abstract_id`) SELECT `id`, `award_id`, `edition_id`, `year`, `category`, `placement`, `person_name`, `institution`, `mentor`, `sort_order`, `created_at`, `updated_at`, `person_id`, `mentor_person_id`, `abstract_id` FROM `award_recipient`;
--> statement-breakpoint
DROP TABLE `award_recipient`;
--> statement-breakpoint
ALTER TABLE `__new_award_recipient` RENAME TO `award_recipient`;
--> statement-breakpoint
CREATE INDEX `ix_award_recipient_abstract` ON `award_recipient` (`abstract_id`);
--> statement-breakpoint
CREATE INDEX `ix_award_recipient_award` ON `award_recipient` (`award_id`);
--> statement-breakpoint
CREATE INDEX `ix_award_recipient_edition` ON `award_recipient` (`edition_id`);
--> statement-breakpoint
CREATE INDEX `ix_award_recipient_mentor_person` ON `award_recipient` (`mentor_person_id`);
--> statement-breakpoint
CREATE INDEX `ix_award_recipient_person_id` ON `award_recipient` (`person_id`);
--> statement-breakpoint
CREATE INDEX `ix_award_recipient_year` ON `award_recipient` (`year`);
--> statement-breakpoint
-- branch_officer
CREATE TABLE `__new_branch_officer` (
	`id` text PRIMARY KEY NOT NULL,
	`section` text NOT NULL,
	`role` text,
	`name` text,
	`affiliation` text,
	`location` text,
	`phone` text,
	`email` text,
	`term` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`term_start` integer,
	`term_end` integer,
	`person_id` text,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_branch_officer`(`id`, `section`, `role`, `name`, `affiliation`, `location`, `phone`, `email`, `term`, `sort_order`, `created_at`, `updated_at`, `term_start`, `term_end`, `person_id`) SELECT `id`, `section`, `role`, `name`, `affiliation`, `location`, `phone`, `email`, `term`, `sort_order`, `created_at`, `updated_at`, `term_start`, `term_end`, `person_id` FROM `branch_officer`;
--> statement-breakpoint
DROP TABLE `branch_officer`;
--> statement-breakpoint
ALTER TABLE `__new_branch_officer` RENAME TO `branch_officer`;
--> statement-breakpoint
CREATE INDEX `ix_branch_officer_person` ON `branch_officer` (`person_id`);
--> statement-breakpoint
CREATE INDEX `ix_branch_officer_section` ON `branch_officer` (`section`,`sort_order`);
--> statement-breakpoint
CREATE TRIGGER `ck_branch_officer_ins` BEFORE INSERT ON `branch_officer` BEGIN
SELECT RAISE(ABORT, 'branch_officer: section is one of officer, board, past') WHERE NOT (NEW.`section` IN ('officer', 'board', 'past'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_branch_officer_upd` BEFORE UPDATE OF `section` ON `branch_officer` BEGIN
SELECT RAISE(ABORT, 'branch_officer: section is one of officer, board, past') WHERE (OLD.`section` IS NOT NEW.`section`) AND NOT (NEW.`section` IN ('officer', 'board', 'past'));
END;
--> statement-breakpoint
-- program_item
CREATE TABLE `__new_program_item` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`abstract_id` text,
	`custom_title` text,
	`note` text,
	`starts_at` integer,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`speaker_id` text,
	`kind` text DEFAULT 'talk' NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `program_session`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`abstract_id`) REFERENCES `abstract`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`speaker_id`) REFERENCES `invited_speaker`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_program_item`(`id`, `session_id`, `abstract_id`, `custom_title`, `note`, `starts_at`, `sort_order`, `created_at`, `updated_at`, `speaker_id`, `kind`) SELECT `id`, `session_id`, `abstract_id`, `custom_title`, `note`, `starts_at`, `sort_order`, `created_at`, `updated_at`, `speaker_id`, `kind` FROM `program_item`;
--> statement-breakpoint
DROP TABLE `program_item`;
--> statement-breakpoint
ALTER TABLE `__new_program_item` RENAME TO `program_item`;
--> statement-breakpoint
CREATE INDEX `ix_program_item_session` ON `program_item` (`session_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_program_item_abstract` ON `program_item` (`abstract_id`);
--> statement-breakpoint
CREATE TRIGGER `ck_program_item_ins` BEFORE INSERT ON `program_item` BEGIN
SELECT RAISE(ABORT, 'program_item: kind is one of talk, poster, keynote, award, meal, break, business, social, panel, networking, career, other') WHERE NOT (NEW.`kind` IN ('talk', 'poster', 'keynote', 'award', 'meal', 'break', 'business', 'social', 'panel', 'networking', 'career', 'other'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_program_item_upd` BEFORE UPDATE OF `kind` ON `program_item` BEGIN
SELECT RAISE(ABORT, 'program_item: kind is one of talk, poster, keynote, award, meal, break, business, social, panel, networking, career, other') WHERE (OLD.`kind` IS NOT NEW.`kind`) AND NOT (NEW.`kind` IN ('talk', 'poster', 'keynote', 'award', 'meal', 'break', 'business', 'social', 'panel', 'networking', 'career', 'other'));
END;
--> statement-breakpoint
PRAGMA foreign_keys=ON;
