-- Per-meeting settings (reviewers see no author names; a note on the public abstracts list), the attendance certificate's
-- wording, the registration agreement and refund rule as platform settings, and the national meetings held in Texas as
-- rows the admin edits (they were app/lib/trail-data.json). The six rows below are the ones that file listed.
CREATE TABLE `trail_national_meeting` (
	`id` text PRIMARY KEY NOT NULL,
	`year` integer NOT NULL,
	`city` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `edition` ADD `hide_authors_from_reviewers` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `edition` ADD `list_note` text;--> statement-breakpoint
ALTER TABLE `platform_settings` ADD `conduct_text` text DEFAULT 'I will treat everyone at the meeting with respect, and I understand organizers may ask anyone who does not to leave.';--> statement-breakpoint
ALTER TABLE `platform_settings` ADD `conduct_url` text;--> statement-breakpoint
ALTER TABLE `platform_settings` ADD `refunds_end_at_early_deadline` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `edition_certificate` ADD `attendance_heading` text;--> statement-breakpoint
ALTER TABLE `edition_certificate` ADD `attendance_text` text;
--> statement-breakpoint
INSERT OR IGNORE INTO `trail_national_meeting` (`id`, `year`, `city`, `name`, `created_at`, `updated_at`) VALUES
('national-2023', 2023, 'Houston', 'ASM Microbe', 1796774400000, 1796774400000),
('national-2013', 2013, 'Dallas', '113th ASM Meeting', 1796774400000, 1796774400000),
('national-2003', 2003, 'Dallas', '103rd ASM Meeting', 1796774400000, 1796774400000),
('national-1991', 1991, 'Dallas', '91st ASM Meeting', 1796774400000, 1796774400000),
('national-1971', 1971, 'Houston', '71st ASM Meeting', 1796774400000, 1796774400000),
('national-1956', 1956, 'Houston', '56th Annual Meeting', 1796774400000, 1796774400000);
--> statement-breakpoint
-- contract: fills only the column this migration adds (list_note IS NULL), with the text the code showed for that meeting until now.
-- The one list note the code carried (the Fall 2017 book printed no abstract text), now that meeting's own field.
UPDATE `edition` SET `list_note` = 'The printed book for this meeting gives titles and presenters only, so these records have no abstract text.' WHERE `slug` = 'fall-2017' AND `list_note` IS NULL;
