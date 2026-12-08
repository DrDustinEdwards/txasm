ALTER TABLE `author` ADD `person_id` text REFERENCES person(id);--> statement-breakpoint
CREATE INDEX `ix_author_person` ON `author` (`person_id`);--> statement-breakpoint
ALTER TABLE `award_recipient` ADD `abstract_id` text REFERENCES abstract(id);--> statement-breakpoint
CREATE INDEX `ix_award_recipient_abstract` ON `award_recipient` (`abstract_id`);