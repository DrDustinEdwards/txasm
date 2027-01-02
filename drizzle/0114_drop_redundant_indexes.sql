-- contract: drops uq_abstract_category (uq_abstract_category_name holds the same keys, without case) and ix_person_institution_person (uq_person_institution leads with person_id); a person applies this one.
DROP INDEX `uq_abstract_category`;--> statement-breakpoint
DROP INDEX `ix_person_institution_person`;