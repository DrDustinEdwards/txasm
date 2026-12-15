-- Submitters confirm any IRB, IACUC or IBC approval before submitting; then the check triggers for the new column (scripts/db-constraints.ts --approvals).
ALTER TABLE `abstract` ADD `approvals_confirmed` integer DEFAULT false NOT NULL;
--> statement-breakpoint
CREATE TRIGGER `ck_abstract_approvals_ins` BEFORE INSERT ON `abstract` BEGIN
SELECT RAISE(ABORT, 'abstract: approvals_confirmed is one of 0, 1') WHERE NOT (NEW.`approvals_confirmed` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_abstract_approvals_upd` BEFORE UPDATE OF `approvals_confirmed` ON `abstract` BEGIN
SELECT RAISE(ABORT, 'abstract: approvals_confirmed is one of 0, 1') WHERE (OLD.`approvals_confirmed` IS NOT NEW.`approvals_confirmed`) AND NOT (NEW.`approvals_confirmed` IN (0, 1));
END;
