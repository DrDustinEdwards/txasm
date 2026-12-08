CREATE INDEX `ix_author_affiliation_affiliation` ON `author_affiliation` (`affiliation_id`);--> statement-breakpoint
CREATE INDEX `ix_book_entry_abstract` ON `book_entry` (`abstract_id`);--> statement-breakpoint
CREATE INDEX `ix_registration_category` ON `registration` (`category_id`);--> statement-breakpoint
CREATE INDEX `ix_registration_item_category` ON `registration_item` (`category_id`);