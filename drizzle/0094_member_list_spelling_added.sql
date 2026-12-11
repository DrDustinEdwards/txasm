-- Whether the join on Names to Review added the membership list line's spelling to its person, so undoing the join
-- takes that spelling off again.
ALTER TABLE `member_list_entry` ADD `spelling_added` integer DEFAULT false NOT NULL;