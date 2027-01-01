-- contract: drops contact_import.submission_ref, which no code writes or reads; a person applies this one.
ALTER TABLE `contact_import` DROP COLUMN `submission_ref`;