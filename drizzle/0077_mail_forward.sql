CREATE TABLE `mail_forward` (
	`id` text PRIMARY KEY NOT NULL,
	`address` text NOT NULL,
	`destination` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ix_mail_forward_address` ON `mail_forward` (`address`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_mail_forward` ON `mail_forward` (`address`,`destination`);