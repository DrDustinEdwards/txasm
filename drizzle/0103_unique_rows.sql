-- One row for a meeting topic whatever its case, a speaker in a session, a capture, and an address that reaches every officer.
CREATE UNIQUE INDEX `uq_abstract_category_name` ON `abstract_category` (`edition_id`,lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX `uq_program_item_speaker` ON `program_item` (`session_id`,`speaker_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_payment_capture` ON `payment` (`provider_capture_id`) WHERE provider_capture_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_mail_forward_officers` ON `mail_forward` (`address`) WHERE destination is null;