CREATE TABLE `decision_release` (
	`abstract_id` text PRIMARY KEY NOT NULL,
	`edition_id` text NOT NULL,
	`released_by_id` text NOT NULL,
	`released_at` integer NOT NULL,
	FOREIGN KEY (`abstract_id`) REFERENCES `abstract`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`released_by_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ix_decision_release_edition` ON `decision_release` (`edition_id`);--> statement-breakpoint
INSERT INTO `decision_release` (`abstract_id`, `edition_id`, `released_by_id`, `released_at`) SELECT `abstract_id`, `edition_id`, `decided_by_id`, `decided_at` FROM `decision`;
