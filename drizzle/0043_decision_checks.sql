-- contract: rebuilds `decision` to add a CHECK (presentation_type exactly on accept); production holds 0 decision rows (read 2026-11-30); approved by Dustin 2026-11-30
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_decision` (
	`id` text PRIMARY KEY NOT NULL,
	`edition_id` text NOT NULL,
	`abstract_id` text NOT NULL,
	`outcome` text NOT NULL,
	`presentation_type` text,
	`decision_message` text,
	`decided_by_id` text NOT NULL,
	`decided_at` integer NOT NULL,
	`notify_state` text DEFAULT 'none' NOT NULL,
	`notified_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`abstract_id`) REFERENCES `abstract`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`decided_by_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ck_decision_presentation" CHECK(("outcome" = 'accept') = ("presentation_type" IS NOT NULL))
);
--> statement-breakpoint
INSERT INTO `__new_decision`("id", "edition_id", "abstract_id", "outcome", "presentation_type", "decision_message", "decided_by_id", "decided_at", "notify_state", "notified_at", "created_at", "updated_at") SELECT "id", "edition_id", "abstract_id", "outcome", "presentation_type", "decision_message", "decided_by_id", "decided_at", "notify_state", "notified_at", "created_at", "updated_at" FROM `decision`;--> statement-breakpoint
DROP TABLE `decision`;--> statement-breakpoint
ALTER TABLE `__new_decision` RENAME TO `decision`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `ix_decision_edition` ON `decision` (`edition_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_decision_abstract` ON `decision` (`abstract_id`);