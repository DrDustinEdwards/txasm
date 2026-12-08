CREATE TABLE `judge_assignment` (
	`id` text PRIMARY KEY NOT NULL,
	`edition_id` text NOT NULL,
	`abstract_id` text NOT NULL,
	`judge_id` text NOT NULL,
	`assigned_by_id` text,
	`comment` text,
	`submitted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`abstract_id`) REFERENCES `abstract`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`judge_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`assigned_by_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ix_judge_assignment_judge` ON `judge_assignment` (`judge_id`);--> statement-breakpoint
CREATE INDEX `ix_judge_assignment_edition` ON `judge_assignment` (`edition_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_judge_assignment` ON `judge_assignment` (`abstract_id`,`judge_id`);--> statement-breakpoint
CREATE TABLE `judge_conflict` (
	`id` text PRIMARY KEY NOT NULL,
	`edition_id` text NOT NULL,
	`abstract_id` text NOT NULL,
	`judge_id` text NOT NULL,
	`note` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`abstract_id`) REFERENCES `abstract`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`judge_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_judge_conflict` ON `judge_conflict` (`abstract_id`,`judge_id`);--> statement-breakpoint
CREATE TABLE `judge_profile` (
	`edition_id` text NOT NULL,
	`user_id` text NOT NULL,
	`institution` text NOT NULL,
	PRIMARY KEY(`edition_id`, `user_id`),
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `judge_score` (
	`assignment_id` text NOT NULL,
	`criterion_id` text NOT NULL,
	`score` integer NOT NULL,
	PRIMARY KEY(`assignment_id`, `criterion_id`),
	FOREIGN KEY (`assignment_id`) REFERENCES `judge_assignment`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`criterion_id`) REFERENCES `judging_criterion`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `judging_criterion` (
	`id` text PRIMARY KEY NOT NULL,
	`edition_id` text NOT NULL,
	`section` text NOT NULL,
	`label` text NOT NULL,
	`description` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ix_judging_criterion_edition` ON `judging_criterion` (`edition_id`);--> statement-breakpoint
CREATE TABLE `judging_round` (
	`edition_id` text PRIMARY KEY NOT NULL,
	`closed_at` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `abstract` ADD `mentor_name` text;--> statement-breakpoint
ALTER TABLE `abstract` ADD `mentor_email` text;--> statement-breakpoint
ALTER TABLE `abstract` ADD `in_competition` integer DEFAULT false NOT NULL;