-- contract: drops and remakes the abstract table's original check triggers so the level list can hold post_baccalaureate; a person applies this one (scripts/db-constraints.ts --levels).
DROP TRIGGER IF EXISTS `ck_abstract_ins`;
--> statement-breakpoint
DROP TRIGGER IF EXISTS `ck_abstract_upd`;
--> statement-breakpoint
CREATE TRIGGER `ck_abstract_ins` BEFORE INSERT ON `abstract` BEGIN
SELECT RAISE(ABORT, 'abstract: level is one of undergraduate, graduate, education, high_school, post_baccalaureate, postdoctoral, staff, fellow, faculty') WHERE NOT (NEW.`level` IS NULL OR NEW.`level` IN ('undergraduate', 'graduate', 'education', 'high_school', 'post_baccalaureate', 'postdoctoral', 'staff', 'fellow', 'faculty'));
SELECT RAISE(ABORT, 'abstract: format is one of oral, poster') WHERE NOT (NEW.`format` IS NULL OR NEW.`format` IN ('oral', 'poster'));
SELECT RAISE(ABORT, 'abstract: code_source is one of printed, generated') WHERE NOT (NEW.`code_source` IS NULL OR NEW.`code_source` IN ('printed', 'generated'));
SELECT RAISE(ABORT, 'abstract: presentation_preference is one of oral, poster, either') WHERE NOT (NEW.`presentation_preference` IN ('oral', 'poster', 'either'));
SELECT RAISE(ABORT, 'abstract: status is one of draft, submitted, under_review, revise, accepted, rejected, withdrawn') WHERE NOT (NEW.`status` IN ('draft', 'submitted', 'under_review', 'revise', 'accepted', 'rejected', 'withdrawn'));
SELECT RAISE(ABORT, 'abstract: in_competition is one of 0, 1') WHERE NOT (NEW.`in_competition` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_abstract_upd` BEFORE UPDATE OF `level`, `format`, `code_source`, `presentation_preference`, `status`, `in_competition` ON `abstract` BEGIN
SELECT RAISE(ABORT, 'abstract: level is one of undergraduate, graduate, education, high_school, post_baccalaureate, postdoctoral, staff, fellow, faculty') WHERE (OLD.`level` IS NOT NEW.`level`) AND NOT (NEW.`level` IS NULL OR NEW.`level` IN ('undergraduate', 'graduate', 'education', 'high_school', 'post_baccalaureate', 'postdoctoral', 'staff', 'fellow', 'faculty'));
SELECT RAISE(ABORT, 'abstract: format is one of oral, poster') WHERE (OLD.`format` IS NOT NEW.`format`) AND NOT (NEW.`format` IS NULL OR NEW.`format` IN ('oral', 'poster'));
SELECT RAISE(ABORT, 'abstract: code_source is one of printed, generated') WHERE (OLD.`code_source` IS NOT NEW.`code_source`) AND NOT (NEW.`code_source` IS NULL OR NEW.`code_source` IN ('printed', 'generated'));
SELECT RAISE(ABORT, 'abstract: presentation_preference is one of oral, poster, either') WHERE (OLD.`presentation_preference` IS NOT NEW.`presentation_preference`) AND NOT (NEW.`presentation_preference` IN ('oral', 'poster', 'either'));
SELECT RAISE(ABORT, 'abstract: status is one of draft, submitted, under_review, revise, accepted, rejected, withdrawn') WHERE (OLD.`status` IS NOT NEW.`status`) AND NOT (NEW.`status` IN ('draft', 'submitted', 'under_review', 'revise', 'accepted', 'rejected', 'withdrawn'));
SELECT RAISE(ABORT, 'abstract: in_competition is one of 0, 1') WHERE (OLD.`in_competition` IS NOT NEW.`in_competition`) AND NOT (NEW.`in_competition` IN (0, 1));
END;
