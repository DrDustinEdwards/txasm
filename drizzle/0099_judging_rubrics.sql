-- The poster and oral judging rubrics with their scores, and what an award's certificate and ranking read; then their check triggers (scripts/db-constraints.ts --rubrics).
CREATE TABLE `judging_item` (
	`id` text PRIMARY KEY NOT NULL,
	`edition_id` text NOT NULL,
	`rubric` text NOT NULL,
	`section` text NOT NULL,
	`label` text NOT NULL,
	`description` text,
	`levels` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `edition`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ix_judging_item_edition` ON `judging_item` (`edition_id`);--> statement-breakpoint
CREATE TABLE `judging_score` (
	`assignment_id` text NOT NULL,
	`item_id` text NOT NULL,
	`score` integer NOT NULL,
	PRIMARY KEY(`assignment_id`, `item_id`),
	FOREIGN KEY (`assignment_id`) REFERENCES `judge_assignment`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`item_id`) REFERENCES `judging_item`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `award` ADD `competition_level` text;--> statement-breakpoint
ALTER TABLE `award` ADD `competition_format` text;--> statement-breakpoint
ALTER TABLE `award` ADD `category_line` text;--> statement-breakpoint
CREATE TRIGGER `ck_award_rubrics_ins` BEFORE INSERT ON `award` BEGIN
SELECT RAISE(ABORT, 'award: competition_level is one of undergraduate, graduate') WHERE NOT (NEW.`competition_level` IS NULL OR NEW.`competition_level` IN ('undergraduate', 'graduate'));
SELECT RAISE(ABORT, 'award: competition_format is one of oral, poster') WHERE NOT (NEW.`competition_format` IS NULL OR NEW.`competition_format` IN ('oral', 'poster'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_award_rubrics_upd` BEFORE UPDATE OF `competition_level`, `competition_format` ON `award` BEGIN
SELECT RAISE(ABORT, 'award: competition_level is one of undergraduate, graduate') WHERE (OLD.`competition_level` IS NOT NEW.`competition_level`) AND NOT (NEW.`competition_level` IS NULL OR NEW.`competition_level` IN ('undergraduate', 'graduate'));
SELECT RAISE(ABORT, 'award: competition_format is one of oral, poster') WHERE (OLD.`competition_format` IS NOT NEW.`competition_format`) AND NOT (NEW.`competition_format` IS NULL OR NEW.`competition_format` IN ('oral', 'poster'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_judging_item_rubrics_ins` BEFORE INSERT ON `judging_item` BEGIN
SELECT RAISE(ABORT, 'judging_item: rubric is one of poster, oral') WHERE NOT (NEW.`rubric` IN ('poster', 'oral'));
SELECT RAISE(ABORT, 'judging_item: section is one of content, delivery, impact, talk') WHERE NOT (NEW.`section` IN ('content', 'delivery', 'impact', 'talk'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_judging_item_rubrics_upd` BEFORE UPDATE OF `rubric`, `section` ON `judging_item` BEGIN
SELECT RAISE(ABORT, 'judging_item: rubric is one of poster, oral') WHERE (OLD.`rubric` IS NOT NEW.`rubric`) AND NOT (NEW.`rubric` IN ('poster', 'oral'));
SELECT RAISE(ABORT, 'judging_item: section is one of content, delivery, impact, talk') WHERE (OLD.`section` IS NOT NEW.`section`) AND NOT (NEW.`section` IN ('content', 'delivery', 'impact', 'talk'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_judging_score_rubrics_ins` BEFORE INSERT ON `judging_score` BEGIN
SELECT RAISE(ABORT, 'judging_score: a score is inside its rubric''s scale') WHERE NOT (typeof(NEW.score) = 'integer' AND NEW.score BETWEEN (SELECT CASE rubric WHEN 'oral' THEN 0 ELSE 1 END FROM judging_item WHERE id = NEW.item_id) AND (SELECT CASE rubric WHEN 'oral' THEN 6 ELSE 5 END FROM judging_item WHERE id = NEW.item_id));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_judging_score_rubrics_upd` BEFORE UPDATE OF `score`, `item_id` ON `judging_score` BEGIN
SELECT RAISE(ABORT, 'judging_score: a score is inside its rubric''s scale') WHERE (OLD.`score` IS NOT NEW.`score` OR OLD.`item_id` IS NOT NEW.`item_id`) AND NOT (typeof(NEW.score) = 'integer' AND NEW.score BETWEEN (SELECT CASE rubric WHEN 'oral' THEN 0 ELSE 1 END FROM judging_item WHERE id = NEW.item_id) AND (SELECT CASE rubric WHEN 'oral' THEN 6 ELSE 5 END FROM judging_item WHERE id = NEW.item_id));
END;
