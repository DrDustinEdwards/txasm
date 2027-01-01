-- contract: folds the one-column registration_setting table into edition.registration_edits_until, copying the values before the table is dropped; a person applies this one.
ALTER TABLE `edition` ADD `registration_edits_until` integer;--> statement-breakpoint
UPDATE `edition` SET `registration_edits_until` = (SELECT `edits_until` FROM `registration_setting` WHERE `registration_setting`.`edition_id` = `edition`.`id`) WHERE `id` IN (SELECT `edition_id` FROM `registration_setting`);--> statement-breakpoint
DROP TABLE `registration_setting`;