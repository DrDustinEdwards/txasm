-- A meeting's plan: its tasks, budget lines, links, rooms, contacts, meals, and venue notes, and where each speaker's and moderator's invitation stands; then their check triggers (scripts/db-constraints.ts --planning).
CREATE TABLE `meeting_plan` (
	`edition_id` text PRIMARY KEY NOT NULL,
	`people` integer,
	`registration_cents` integer,
	`tax_bps` integer,
	`arrival` text,
	`equipment` text,
	`contract` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `plan_budget_line` (
	`id` text PRIMARY KEY NOT NULL,
	`edition_id` text NOT NULL,
	`kind` text NOT NULL,
	`section` text,
	`label` text NOT NULL,
	`quantity` integer,
	`unit_cents` integer,
	`taxed` integer DEFAULT false NOT NULL,
	`actual_cents` integer,
	`note` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ix_plan_budget_line_edition` ON `plan_budget_line` (`edition_id`);--> statement-breakpoint
CREATE TABLE `plan_contact` (
	`id` text PRIMARY KEY NOT NULL,
	`edition_id` text NOT NULL,
	`role` text NOT NULL,
	`name` text NOT NULL,
	`organization` text,
	`email` text,
	`phone` text,
	`note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ix_plan_contact_edition` ON `plan_contact` (`edition_id`);--> statement-breakpoint
CREATE TABLE `plan_link` (
	`id` text PRIMARY KEY NOT NULL,
	`edition_id` text NOT NULL,
	`label` text NOT NULL,
	`url` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ix_plan_link_edition` ON `plan_link` (`edition_id`);--> statement-breakpoint
CREATE TABLE `plan_meal` (
	`id` text PRIMARY KEY NOT NULL,
	`edition_id` text NOT NULL,
	`name` text NOT NULL,
	`served_on` text,
	`served_at` text,
	`headcount` integer,
	`caterer` text,
	`note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ix_plan_meal_edition` ON `plan_meal` (`edition_id`);--> statement-breakpoint
CREATE TABLE `plan_room` (
	`id` text PRIMARY KEY NOT NULL,
	`edition_id` text NOT NULL,
	`room` text NOT NULL,
	`used_on` text,
	`starts_at` text,
	`ends_at` text,
	`purpose` text,
	`note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ix_plan_room_edition` ON `plan_room` (`edition_id`);--> statement-breakpoint
CREATE TABLE `plan_task` (
	`id` text PRIMARY KEY NOT NULL,
	`edition_id` text NOT NULL,
	`area` text NOT NULL,
	`title` text NOT NULL,
	`owner` text,
	`due_on` text,
	`page` text,
	`note` text,
	`steps` text,
	`done_at` integer,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ix_plan_task_edition` ON `plan_task` (`edition_id`);--> statement-breakpoint
ALTER TABLE `invited_speaker` ADD `invitation` text;--> statement-breakpoint
ALTER TABLE `program_session` ADD `moderator_invitation` text;
--> statement-breakpoint
CREATE TRIGGER `ck_invited_speaker_planning_ins` BEFORE INSERT ON `invited_speaker` BEGIN
SELECT RAISE(ABORT, 'invited_speaker: invitation is one of invited, confirmed, declined') WHERE NOT (NEW.`invitation` IS NULL OR NEW.`invitation` IN ('invited', 'confirmed', 'declined'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_invited_speaker_planning_upd` BEFORE UPDATE OF `invitation` ON `invited_speaker` BEGIN
SELECT RAISE(ABORT, 'invited_speaker: invitation is one of invited, confirmed, declined') WHERE (OLD.`invitation` IS NOT NEW.`invitation`) AND NOT (NEW.`invitation` IS NULL OR NEW.`invitation` IN ('invited', 'confirmed', 'declined'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_meeting_plan_planning_ins` BEFORE INSERT ON `meeting_plan` BEGIN
SELECT RAISE(ABORT, 'meeting_plan: registration_cents is a whole number of cents, zero or more') WHERE NOT (NEW.`registration_cents` IS NULL OR (typeof(NEW.`registration_cents`) = 'integer' AND NEW.`registration_cents` >= 0));
SELECT RAISE(ABORT, 'meeting_plan: people is a whole number of 1 or more, or none') WHERE NOT (NEW.people IS NULL OR (typeof(NEW.people) = 'integer' AND NEW.people >= 1));
SELECT RAISE(ABORT, 'meeting_plan: tax_bps is a whole number from 0 to 10000, or none') WHERE NOT (NEW.tax_bps IS NULL OR (typeof(NEW.tax_bps) = 'integer' AND NEW.tax_bps BETWEEN 0 AND 10000));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_meeting_plan_planning_upd` BEFORE UPDATE OF `registration_cents`, `people`, `tax_bps` ON `meeting_plan` BEGIN
SELECT RAISE(ABORT, 'meeting_plan: registration_cents is a whole number of cents, zero or more') WHERE (OLD.`registration_cents` IS NOT NEW.`registration_cents`) AND NOT (NEW.`registration_cents` IS NULL OR (typeof(NEW.`registration_cents`) = 'integer' AND NEW.`registration_cents` >= 0));
SELECT RAISE(ABORT, 'meeting_plan: people is a whole number of 1 or more, or none') WHERE (OLD.`people` IS NOT NEW.`people`) AND NOT (NEW.people IS NULL OR (typeof(NEW.people) = 'integer' AND NEW.people >= 1));
SELECT RAISE(ABORT, 'meeting_plan: tax_bps is a whole number from 0 to 10000, or none') WHERE (OLD.`tax_bps` IS NOT NEW.`tax_bps`) AND NOT (NEW.tax_bps IS NULL OR (typeof(NEW.tax_bps) = 'integer' AND NEW.tax_bps BETWEEN 0 AND 10000));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_plan_budget_line_planning_ins` BEFORE INSERT ON `plan_budget_line` BEGIN
SELECT RAISE(ABORT, 'plan_budget_line: kind is one of income, expense') WHERE NOT (NEW.`kind` IN ('income', 'expense'));
SELECT RAISE(ABORT, 'plan_budget_line: taxed is one of 0, 1') WHERE NOT (NEW.`taxed` IN (0, 1));
SELECT RAISE(ABORT, 'plan_budget_line: quantity is a whole number of 0 or more, or none') WHERE NOT (NEW.quantity IS NULL OR (typeof(NEW.quantity) = 'integer' AND NEW.quantity >= 0));
SELECT RAISE(ABORT, 'plan_budget_line: unit_cents is a whole number of cents, zero or more') WHERE NOT (NEW.`unit_cents` IS NULL OR (typeof(NEW.`unit_cents`) = 'integer' AND NEW.`unit_cents` >= 0));
SELECT RAISE(ABORT, 'plan_budget_line: actual_cents is a whole number of cents, zero or more') WHERE NOT (NEW.`actual_cents` IS NULL OR (typeof(NEW.`actual_cents`) = 'integer' AND NEW.`actual_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_plan_budget_line_planning_upd` BEFORE UPDATE OF `kind`, `taxed`, `quantity`, `unit_cents`, `actual_cents` ON `plan_budget_line` BEGIN
SELECT RAISE(ABORT, 'plan_budget_line: kind is one of income, expense') WHERE (OLD.`kind` IS NOT NEW.`kind`) AND NOT (NEW.`kind` IN ('income', 'expense'));
SELECT RAISE(ABORT, 'plan_budget_line: taxed is one of 0, 1') WHERE (OLD.`taxed` IS NOT NEW.`taxed`) AND NOT (NEW.`taxed` IN (0, 1));
SELECT RAISE(ABORT, 'plan_budget_line: quantity is a whole number of 0 or more, or none') WHERE (OLD.`quantity` IS NOT NEW.`quantity`) AND NOT (NEW.quantity IS NULL OR (typeof(NEW.quantity) = 'integer' AND NEW.quantity >= 0));
SELECT RAISE(ABORT, 'plan_budget_line: unit_cents is a whole number of cents, zero or more') WHERE (OLD.`unit_cents` IS NOT NEW.`unit_cents`) AND NOT (NEW.`unit_cents` IS NULL OR (typeof(NEW.`unit_cents`) = 'integer' AND NEW.`unit_cents` >= 0));
SELECT RAISE(ABORT, 'plan_budget_line: actual_cents is a whole number of cents, zero or more') WHERE (OLD.`actual_cents` IS NOT NEW.`actual_cents`) AND NOT (NEW.`actual_cents` IS NULL OR (typeof(NEW.`actual_cents`) = 'integer' AND NEW.`actual_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_program_session_planning_ins` BEFORE INSERT ON `program_session` BEGIN
SELECT RAISE(ABORT, 'program_session: moderator_invitation is one of invited, confirmed, declined') WHERE NOT (NEW.`moderator_invitation` IS NULL OR NEW.`moderator_invitation` IN ('invited', 'confirmed', 'declined'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_program_session_planning_upd` BEFORE UPDATE OF `moderator_invitation` ON `program_session` BEGIN
SELECT RAISE(ABORT, 'program_session: moderator_invitation is one of invited, confirmed, declined') WHERE (OLD.`moderator_invitation` IS NOT NEW.`moderator_invitation`) AND NOT (NEW.`moderator_invitation` IS NULL OR NEW.`moderator_invitation` IN ('invited', 'confirmed', 'declined'));
END;
