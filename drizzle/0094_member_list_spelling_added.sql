-- Whether the join on Names to Review added the membership list line's spelling to its person, so undoing the join
-- takes that spelling off again; and the check triggers for the new column (scripts/db-constraints.ts --spelling).
ALTER TABLE `member_list_entry` ADD `spelling_added` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE TRIGGER `ck_member_list_entry_spelling_ins` BEFORE INSERT ON `member_list_entry` BEGIN
SELECT RAISE(ABORT, 'member_list_entry: spelling_added is one of 0, 1') WHERE NOT (NEW.`spelling_added` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_member_list_entry_spelling_upd` BEFORE UPDATE OF `spelling_added` ON `member_list_entry` BEGIN
SELECT RAISE(ABORT, 'member_list_entry: spelling_added is one of 0, 1') WHERE (OLD.`spelling_added` IS NOT NEW.`spelling_added`) AND NOT (NEW.`spelling_added` IN (0, 1));
END;
