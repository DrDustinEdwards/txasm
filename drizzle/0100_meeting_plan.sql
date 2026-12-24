-- A meeting's plan: its tasks, budget lines, contacts, meals, and venue notes; then their check triggers (scripts/db-constraints.ts --planning).
CREATE TABLE `meeting_plan` (
	`edition_id` text PRIMARY KEY NOT NULL,
	`registration_expected_cents` integer,
	`rooms` text,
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
	`label` text NOT NULL,
	`expected_cents` integer,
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
CREATE TABLE `plan_task` (
	`id` text PRIMARY KEY NOT NULL,
	`edition_id` text NOT NULL,
	`area` text NOT NULL,
	`title` text NOT NULL,
	`owner` text,
	`due_on` text,
	`page` text,
	`note` text,
	`done_at` integer,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ix_plan_task_edition` ON `plan_task` (`edition_id`);
--> statement-breakpoint
CREATE TRIGGER `ck_meeting_plan_planning_ins` BEFORE INSERT ON `meeting_plan` BEGIN
SELECT RAISE(ABORT, 'meeting_plan: registration_expected_cents is a whole number of cents, zero or more') WHERE NOT (NEW.`registration_expected_cents` IS NULL OR (typeof(NEW.`registration_expected_cents`) = 'integer' AND NEW.`registration_expected_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_meeting_plan_planning_upd` BEFORE UPDATE OF `registration_expected_cents` ON `meeting_plan` BEGIN
SELECT RAISE(ABORT, 'meeting_plan: registration_expected_cents is a whole number of cents, zero or more') WHERE (OLD.`registration_expected_cents` IS NOT NEW.`registration_expected_cents`) AND NOT (NEW.`registration_expected_cents` IS NULL OR (typeof(NEW.`registration_expected_cents`) = 'integer' AND NEW.`registration_expected_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_plan_budget_line_planning_ins` BEFORE INSERT ON `plan_budget_line` BEGIN
SELECT RAISE(ABORT, 'plan_budget_line: kind is one of income, expense') WHERE NOT (NEW.`kind` IN ('income', 'expense'));
SELECT RAISE(ABORT, 'plan_budget_line: expected_cents is a whole number of cents, zero or more') WHERE NOT (NEW.`expected_cents` IS NULL OR (typeof(NEW.`expected_cents`) = 'integer' AND NEW.`expected_cents` >= 0));
SELECT RAISE(ABORT, 'plan_budget_line: actual_cents is a whole number of cents, zero or more') WHERE NOT (NEW.`actual_cents` IS NULL OR (typeof(NEW.`actual_cents`) = 'integer' AND NEW.`actual_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_plan_budget_line_planning_upd` BEFORE UPDATE OF `kind`, `expected_cents`, `actual_cents` ON `plan_budget_line` BEGIN
SELECT RAISE(ABORT, 'plan_budget_line: kind is one of income, expense') WHERE (OLD.`kind` IS NOT NEW.`kind`) AND NOT (NEW.`kind` IN ('income', 'expense'));
SELECT RAISE(ABORT, 'plan_budget_line: expected_cents is a whole number of cents, zero or more') WHERE (OLD.`expected_cents` IS NOT NEW.`expected_cents`) AND NOT (NEW.`expected_cents` IS NULL OR (typeof(NEW.`expected_cents`) = 'integer' AND NEW.`expected_cents` >= 0));
SELECT RAISE(ABORT, 'plan_budget_line: actual_cents is a whole number of cents, zero or more') WHERE (OLD.`actual_cents` IS NOT NEW.`actual_cents`) AND NOT (NEW.`actual_cents` IS NULL OR (typeof(NEW.`actual_cents`) = 'integer' AND NEW.`actual_cents` >= 0));
END;
