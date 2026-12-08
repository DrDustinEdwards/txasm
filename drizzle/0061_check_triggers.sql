CREATE TRIGGER `ck_abstract_ins` BEFORE INSERT ON `abstract` BEGIN
SELECT RAISE(ABORT, 'abstract: level is one of undergraduate, graduate, education, high_school, postdoctoral, staff, fellow, faculty') WHERE NOT (NEW.`level` IS NULL OR NEW.`level` IN ('undergraduate', 'graduate', 'education', 'high_school', 'postdoctoral', 'staff', 'fellow', 'faculty'));
SELECT RAISE(ABORT, 'abstract: format is one of oral, poster') WHERE NOT (NEW.`format` IS NULL OR NEW.`format` IN ('oral', 'poster'));
SELECT RAISE(ABORT, 'abstract: code_source is one of printed, generated') WHERE NOT (NEW.`code_source` IS NULL OR NEW.`code_source` IN ('printed', 'generated'));
SELECT RAISE(ABORT, 'abstract: presentation_preference is one of oral, poster, either') WHERE NOT (NEW.`presentation_preference` IN ('oral', 'poster', 'either'));
SELECT RAISE(ABORT, 'abstract: status is one of draft, submitted, under_review, revise, accepted, rejected, withdrawn') WHERE NOT (NEW.`status` IN ('draft', 'submitted', 'under_review', 'revise', 'accepted', 'rejected', 'withdrawn'));
SELECT RAISE(ABORT, 'abstract: in_competition is one of 0, 1') WHERE NOT (NEW.`in_competition` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_abstract_upd` BEFORE UPDATE OF `level`, `format`, `code_source`, `presentation_preference`, `status`, `in_competition` ON `abstract` BEGIN
SELECT RAISE(ABORT, 'abstract: level is one of undergraduate, graduate, education, high_school, postdoctoral, staff, fellow, faculty') WHERE (OLD.`level` IS NOT NEW.`level`) AND NOT (NEW.`level` IS NULL OR NEW.`level` IN ('undergraduate', 'graduate', 'education', 'high_school', 'postdoctoral', 'staff', 'fellow', 'faculty'));
SELECT RAISE(ABORT, 'abstract: format is one of oral, poster') WHERE (OLD.`format` IS NOT NEW.`format`) AND NOT (NEW.`format` IS NULL OR NEW.`format` IN ('oral', 'poster'));
SELECT RAISE(ABORT, 'abstract: code_source is one of printed, generated') WHERE (OLD.`code_source` IS NOT NEW.`code_source`) AND NOT (NEW.`code_source` IS NULL OR NEW.`code_source` IN ('printed', 'generated'));
SELECT RAISE(ABORT, 'abstract: presentation_preference is one of oral, poster, either') WHERE (OLD.`presentation_preference` IS NOT NEW.`presentation_preference`) AND NOT (NEW.`presentation_preference` IN ('oral', 'poster', 'either'));
SELECT RAISE(ABORT, 'abstract: status is one of draft, submitted, under_review, revise, accepted, rejected, withdrawn') WHERE (OLD.`status` IS NOT NEW.`status`) AND NOT (NEW.`status` IN ('draft', 'submitted', 'under_review', 'revise', 'accepted', 'rejected', 'withdrawn'));
SELECT RAISE(ABORT, 'abstract: in_competition is one of 0, 1') WHERE (OLD.`in_competition` IS NOT NEW.`in_competition`) AND NOT (NEW.`in_competition` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_abstract_book_ins` BEFORE INSERT ON `abstract_book` BEGIN
SELECT RAISE(ABORT, 'abstract_book: status is one of draft, published') WHERE NOT (NEW.`status` IN ('draft', 'published'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_abstract_book_upd` BEFORE UPDATE OF `status` ON `abstract_book` BEGIN
SELECT RAISE(ABORT, 'abstract_book: status is one of draft, published') WHERE (OLD.`status` IS NOT NEW.`status`) AND NOT (NEW.`status` IN ('draft', 'published'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_author_ins` BEFORE INSERT ON `author` BEGIN
SELECT RAISE(ABORT, 'author: is_presenting is one of 0, 1') WHERE NOT (NEW.`is_presenting` IN (0, 1));
SELECT RAISE(ABORT, 'author: is_corresponding is one of 0, 1') WHERE NOT (NEW.`is_corresponding` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_author_upd` BEFORE UPDATE OF `is_presenting`, `is_corresponding` ON `author` BEGIN
SELECT RAISE(ABORT, 'author: is_presenting is one of 0, 1') WHERE (OLD.`is_presenting` IS NOT NEW.`is_presenting`) AND NOT (NEW.`is_presenting` IN (0, 1));
SELECT RAISE(ABORT, 'author: is_corresponding is one of 0, 1') WHERE (OLD.`is_corresponding` IS NOT NEW.`is_corresponding`) AND NOT (NEW.`is_corresponding` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_book_entry_ins` BEFORE INSERT ON `book_entry` BEGIN
SELECT RAISE(ABORT, 'book_entry: included is one of 0, 1') WHERE NOT (NEW.`included` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_book_entry_upd` BEFORE UPDATE OF `included` ON `book_entry` BEGIN
SELECT RAISE(ABORT, 'book_entry: included is one of 0, 1') WHERE (OLD.`included` IS NOT NEW.`included`) AND NOT (NEW.`included` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_branch_officer_ins` BEFORE INSERT ON `branch_officer` BEGIN
SELECT RAISE(ABORT, 'branch_officer: section is one of officer, board, past') WHERE NOT (NEW.`section` IN ('officer', 'board', 'past'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_branch_officer_upd` BEFORE UPDATE OF `section` ON `branch_officer` BEGIN
SELECT RAISE(ABORT, 'branch_officer: section is one of officer, board, past') WHERE (OLD.`section` IS NOT NEW.`section`) AND NOT (NEW.`section` IN ('officer', 'board', 'past'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_decision_ins` BEFORE INSERT ON `decision` BEGIN
SELECT RAISE(ABORT, 'decision: outcome is one of accept, reject, revise') WHERE NOT (NEW.`outcome` IN ('accept', 'reject', 'revise'));
SELECT RAISE(ABORT, 'decision: presentation_type is one of oral, poster') WHERE NOT (NEW.`presentation_type` IS NULL OR NEW.`presentation_type` IN ('oral', 'poster'));
SELECT RAISE(ABORT, 'decision: notify_state is one of none, in_app, emailed') WHERE NOT (NEW.`notify_state` IN ('none', 'in_app', 'emailed'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_decision_upd` BEFORE UPDATE OF `outcome`, `presentation_type`, `notify_state` ON `decision` BEGIN
SELECT RAISE(ABORT, 'decision: outcome is one of accept, reject, revise') WHERE (OLD.`outcome` IS NOT NEW.`outcome`) AND NOT (NEW.`outcome` IN ('accept', 'reject', 'revise'));
SELECT RAISE(ABORT, 'decision: presentation_type is one of oral, poster') WHERE (OLD.`presentation_type` IS NOT NEW.`presentation_type`) AND NOT (NEW.`presentation_type` IS NULL OR NEW.`presentation_type` IN ('oral', 'poster'));
SELECT RAISE(ABORT, 'decision: notify_state is one of none, in_app, emailed') WHERE (OLD.`notify_state` IS NOT NEW.`notify_state`) AND NOT (NEW.`notify_state` IN ('none', 'in_app', 'emailed'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_document_ins` BEFORE INSERT ON `document` BEGIN
SELECT RAISE(ABORT, 'document: category is one of newsletter, abstract_book, program, brand_image, other') WHERE NOT (NEW.`category` IN ('newsletter', 'abstract_book', 'program', 'brand_image', 'other'));
SELECT RAISE(ABORT, 'document: status is one of draft, published') WHERE NOT (NEW.`status` IN ('draft', 'published'));
SELECT RAISE(ABORT, 'document: source is one of generated, uploaded') WHERE NOT (NEW.`source` IN ('generated', 'uploaded'));
SELECT RAISE(ABORT, 'document: season is one of spring, fall') WHERE NOT (NEW.`season` IS NULL OR NEW.`season` IN ('spring', 'fall'));
SELECT RAISE(ABORT, 'document: file_kind is one of pdf, image') WHERE NOT (NEW.`file_kind` IN ('pdf', 'image'));
SELECT RAISE(ABORT, 'document: gen_status is one of pending, generating, ready, failed') WHERE NOT (NEW.`gen_status` IS NULL OR NEW.`gen_status` IN ('pending', 'generating', 'ready', 'failed'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_document_upd` BEFORE UPDATE OF `category`, `status`, `source`, `season`, `file_kind`, `gen_status` ON `document` BEGIN
SELECT RAISE(ABORT, 'document: category is one of newsletter, abstract_book, program, brand_image, other') WHERE (OLD.`category` IS NOT NEW.`category`) AND NOT (NEW.`category` IN ('newsletter', 'abstract_book', 'program', 'brand_image', 'other'));
SELECT RAISE(ABORT, 'document: status is one of draft, published') WHERE (OLD.`status` IS NOT NEW.`status`) AND NOT (NEW.`status` IN ('draft', 'published'));
SELECT RAISE(ABORT, 'document: source is one of generated, uploaded') WHERE (OLD.`source` IS NOT NEW.`source`) AND NOT (NEW.`source` IN ('generated', 'uploaded'));
SELECT RAISE(ABORT, 'document: season is one of spring, fall') WHERE (OLD.`season` IS NOT NEW.`season`) AND NOT (NEW.`season` IS NULL OR NEW.`season` IN ('spring', 'fall'));
SELECT RAISE(ABORT, 'document: file_kind is one of pdf, image') WHERE (OLD.`file_kind` IS NOT NEW.`file_kind`) AND NOT (NEW.`file_kind` IN ('pdf', 'image'));
SELECT RAISE(ABORT, 'document: gen_status is one of pending, generating, ready, failed') WHERE (OLD.`gen_status` IS NOT NEW.`gen_status`) AND NOT (NEW.`gen_status` IS NULL OR NEW.`gen_status` IN ('pending', 'generating', 'ready', 'failed'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_edition_ins` BEFORE INSERT ON `edition` BEGIN
SELECT RAISE(ABORT, 'edition: season is one of spring, fall') WHERE NOT (NEW.`season` IN ('spring', 'fall'));
SELECT RAISE(ABORT, 'edition: status is one of draft, registration_open, submission_open, review, decisions, scheduled, complete, archived') WHERE NOT (NEW.`status` IN ('draft', 'registration_open', 'submission_open', 'review', 'decisions', 'scheduled', 'complete', 'archived'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_edition_upd` BEFORE UPDATE OF `season`, `status` ON `edition` BEGIN
SELECT RAISE(ABORT, 'edition: season is one of spring, fall') WHERE (OLD.`season` IS NOT NEW.`season`) AND NOT (NEW.`season` IN ('spring', 'fall'));
SELECT RAISE(ABORT, 'edition: status is one of draft, registration_open, submission_open, review, decisions, scheduled, complete, archived') WHERE (OLD.`status` IS NOT NEW.`status`) AND NOT (NEW.`status` IN ('draft', 'registration_open', 'submission_open', 'review', 'decisions', 'scheduled', 'complete', 'archived'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_invited_speaker_ins` BEFORE INSERT ON `invited_speaker` BEGIN
SELECT RAISE(ABORT, 'invited_speaker: role is one of keynote, goldschmidt_lecture, award_lecture, career, other') WHERE NOT (NEW.`role` IS NULL OR NEW.`role` IN ('keynote', 'goldschmidt_lecture', 'award_lecture', 'career', 'other'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_invited_speaker_upd` BEFORE UPDATE OF `role` ON `invited_speaker` BEGIN
SELECT RAISE(ABORT, 'invited_speaker: role is one of keynote, goldschmidt_lecture, award_lecture, career, other') WHERE (OLD.`role` IS NOT NEW.`role`) AND NOT (NEW.`role` IS NULL OR NEW.`role` IN ('keynote', 'goldschmidt_lecture', 'award_lecture', 'career', 'other'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_judge_score_ins` BEFORE INSERT ON `judge_score` BEGIN
SELECT RAISE(ABORT, 'judge_score: a score is a whole number from 1 to 5') WHERE NOT (typeof(NEW.score) = 'integer' AND NEW.score BETWEEN 1 AND 5);
END;
--> statement-breakpoint
CREATE TRIGGER `ck_judge_score_upd` BEFORE UPDATE OF `score` ON `judge_score` BEGIN
SELECT RAISE(ABORT, 'judge_score: a score is a whole number from 1 to 5') WHERE (OLD.`score` IS NOT NEW.`score`) AND NOT (typeof(NEW.score) = 'integer' AND NEW.score BETWEEN 1 AND 5);
END;
--> statement-breakpoint
CREATE TRIGGER `ck_judging_criterion_ins` BEFORE INSERT ON `judging_criterion` BEGIN
SELECT RAISE(ABORT, 'judging_criterion: section is one of content, presentation') WHERE NOT (NEW.`section` IN ('content', 'presentation'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_judging_criterion_upd` BEFORE UPDATE OF `section` ON `judging_criterion` BEGIN
SELECT RAISE(ABORT, 'judging_criterion: section is one of content, presentation') WHERE (OLD.`section` IS NOT NEW.`section`) AND NOT (NEW.`section` IN ('content', 'presentation'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_media_revision_ins` BEFORE INSERT ON `media_revision` BEGIN
SELECT RAISE(ABORT, 'media_revision: reason is one of upload, import, replace, transform, resize, revert') WHERE NOT (NEW.`reason` IN ('upload', 'import', 'replace', 'transform', 'resize', 'revert'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_media_revision_upd` BEFORE UPDATE OF `reason` ON `media_revision` BEGIN
SELECT RAISE(ABORT, 'media_revision: reason is one of upload, import, replace, transform, resize, revert') WHERE (OLD.`reason` IS NOT NEW.`reason`) AND NOT (NEW.`reason` IN ('upload', 'import', 'replace', 'transform', 'resize', 'revert'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_meeting_role_ins` BEFORE INSERT ON `meeting_role` BEGIN
SELECT RAISE(ABORT, 'meeting_role: role is one of organizer, local_host, program_chair, reviewer, judge, moderator, speaker') WHERE NOT (NEW.`role` IN ('organizer', 'local_host', 'program_chair', 'reviewer', 'judge', 'moderator', 'speaker'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_meeting_role_upd` BEFORE UPDATE OF `role` ON `meeting_role` BEGIN
SELECT RAISE(ABORT, 'meeting_role: role is one of organizer, local_host, program_chair, reviewer, judge, moderator, speaker') WHERE (OLD.`role` IS NOT NEW.`role`) AND NOT (NEW.`role` IN ('organizer', 'local_host', 'program_chair', 'reviewer', 'judge', 'moderator', 'speaker'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_membership_ins` BEFORE INSERT ON `membership` BEGIN
SELECT RAISE(ABORT, 'membership: kind is one of registration, dues') WHERE NOT (NEW.`kind` IN ('registration', 'dues'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_membership_upd` BEFORE UPDATE OF `kind` ON `membership` BEGIN
SELECT RAISE(ABORT, 'membership: kind is one of registration, dues') WHERE (OLD.`kind` IS NOT NEW.`kind`) AND NOT (NEW.`kind` IN ('registration', 'dues'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_page_revision_ins` BEFORE INSERT ON `page_revision` BEGIN
SELECT RAISE(ABORT, 'page_revision: event is one of save, publish, unpublish') WHERE NOT (NEW.`event` IN ('save', 'publish', 'unpublish'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_page_revision_upd` BEFORE UPDATE OF `event` ON `page_revision` BEGIN
SELECT RAISE(ABORT, 'page_revision: event is one of save, publish, unpublish') WHERE (OLD.`event` IS NOT NEW.`event`) AND NOT (NEW.`event` IN ('save', 'publish', 'unpublish'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_passkey_ins` BEFORE INSERT ON `passkey` BEGIN
SELECT RAISE(ABORT, 'passkey: backed_up is one of 0, 1') WHERE NOT (NEW.`backed_up` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_passkey_upd` BEFORE UPDATE OF `backed_up` ON `passkey` BEGIN
SELECT RAISE(ABORT, 'passkey: backed_up is one of 0, 1') WHERE (OLD.`backed_up` IS NOT NEW.`backed_up`) AND NOT (NEW.`backed_up` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_payment_ins` BEFORE INSERT ON `payment` BEGIN
SELECT RAISE(ABORT, 'payment: provider is one of paypal, stripe') WHERE NOT (NEW.`provider` IN ('paypal', 'stripe'));
SELECT RAISE(ABORT, 'payment: status is one of created, pending, completed, failed, refunded, duplicate, mismatch') WHERE NOT (NEW.`status` IN ('created', 'pending', 'completed', 'failed', 'refunded', 'duplicate', 'mismatch'));
SELECT RAISE(ABORT, 'payment: amount_cents is a whole number of cents, zero or more') WHERE NOT ((typeof(NEW.`amount_cents`) = 'integer' AND NEW.`amount_cents` >= 0));
SELECT RAISE(ABORT, 'payment: captured_cents is a whole number of cents, zero or more') WHERE NOT (NEW.`captured_cents` IS NULL OR (typeof(NEW.`captured_cents`) = 'integer' AND NEW.`captured_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_payment_upd` BEFORE UPDATE OF `provider`, `status`, `amount_cents`, `captured_cents` ON `payment` BEGIN
SELECT RAISE(ABORT, 'payment: provider is one of paypal, stripe') WHERE (OLD.`provider` IS NOT NEW.`provider`) AND NOT (NEW.`provider` IN ('paypal', 'stripe'));
SELECT RAISE(ABORT, 'payment: status is one of created, pending, completed, failed, refunded, duplicate, mismatch') WHERE (OLD.`status` IS NOT NEW.`status`) AND NOT (NEW.`status` IN ('created', 'pending', 'completed', 'failed', 'refunded', 'duplicate', 'mismatch'));
SELECT RAISE(ABORT, 'payment: amount_cents is a whole number of cents, zero or more') WHERE (OLD.`amount_cents` IS NOT NEW.`amount_cents`) AND NOT ((typeof(NEW.`amount_cents`) = 'integer' AND NEW.`amount_cents` >= 0));
SELECT RAISE(ABORT, 'payment: captured_cents is a whole number of cents, zero or more') WHERE (OLD.`captured_cents` IS NOT NEW.`captured_cents`) AND NOT (NEW.`captured_cents` IS NULL OR (typeof(NEW.`captured_cents`) = 'integer' AND NEW.`captured_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_payment_registration_ins` BEFORE INSERT ON `payment_registration` BEGIN
SELECT RAISE(ABORT, 'payment_registration: amount_cents is a whole number of cents, zero or more') WHERE NOT ((typeof(NEW.`amount_cents`) = 'integer' AND NEW.`amount_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_payment_registration_upd` BEFORE UPDATE OF `amount_cents` ON `payment_registration` BEGIN
SELECT RAISE(ABORT, 'payment_registration: amount_cents is a whole number of cents, zero or more') WHERE (OLD.`amount_cents` IS NOT NEW.`amount_cents`) AND NOT ((typeof(NEW.`amount_cents`) = 'integer' AND NEW.`amount_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_person_ins` BEFORE INSERT ON `person` BEGIN
SELECT RAISE(ABORT, 'person: hidden is one of 0, 1') WHERE NOT (NEW.`hidden` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_person_upd` BEFORE UPDATE OF `hidden` ON `person` BEGIN
SELECT RAISE(ABORT, 'person: hidden is one of 0, 1') WHERE (OLD.`hidden` IS NOT NEW.`hidden`) AND NOT (NEW.`hidden` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_person_email_ins` BEFORE INSERT ON `person_email` BEGIN
SELECT RAISE(ABORT, 'person_email: verified is one of 0, 1') WHERE NOT (NEW.`verified` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_person_email_upd` BEFORE UPDATE OF `verified` ON `person_email` BEGIN
SELECT RAISE(ABORT, 'person_email: verified is one of 0, 1') WHERE (OLD.`verified` IS NOT NEW.`verified`) AND NOT (NEW.`verified` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_program_item_ins` BEFORE INSERT ON `program_item` BEGIN
SELECT RAISE(ABORT, 'program_item: kind is one of talk, poster, keynote, award, meal, break, business, social, panel, networking, career, other') WHERE NOT (NEW.`kind` IN ('talk', 'poster', 'keynote', 'award', 'meal', 'break', 'business', 'social', 'panel', 'networking', 'career', 'other'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_program_item_upd` BEFORE UPDATE OF `kind` ON `program_item` BEGIN
SELECT RAISE(ABORT, 'program_item: kind is one of talk, poster, keynote, award, meal, break, business, social, panel, networking, career, other') WHERE (OLD.`kind` IS NOT NEW.`kind`) AND NOT (NEW.`kind` IN ('talk', 'poster', 'keynote', 'award', 'meal', 'break', 'business', 'social', 'panel', 'networking', 'career', 'other'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_registration_ins` BEFORE INSERT ON `registration` BEGIN
SELECT RAISE(ABORT, 'registration: photo_ok is one of 0, 1') WHERE NOT (NEW.`photo_ok` IN (0, 1));
SELECT RAISE(ABORT, 'registration: status is one of active, canceled') WHERE NOT (NEW.`status` IN ('active', 'canceled'));
SELECT RAISE(ABORT, 'registration: payment_status is one of unpaid, paid, refunded, waived') WHERE NOT (NEW.`payment_status` IN ('unpaid', 'paid', 'refunded', 'waived'));
SELECT RAISE(ABORT, 'registration: payment_method is one of card, paypal, check, invoice, other') WHERE NOT (NEW.`payment_method` IS NULL OR NEW.`payment_method` IN ('card', 'paypal', 'check', 'invoice', 'other'));
SELECT RAISE(ABORT, 'registration: total_cents is a whole number of cents, zero or more') WHERE NOT ((typeof(NEW.`total_cents`) = 'integer' AND NEW.`total_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_registration_upd` BEFORE UPDATE OF `photo_ok`, `status`, `payment_status`, `payment_method`, `total_cents` ON `registration` BEGIN
SELECT RAISE(ABORT, 'registration: photo_ok is one of 0, 1') WHERE (OLD.`photo_ok` IS NOT NEW.`photo_ok`) AND NOT (NEW.`photo_ok` IN (0, 1));
SELECT RAISE(ABORT, 'registration: status is one of active, canceled') WHERE (OLD.`status` IS NOT NEW.`status`) AND NOT (NEW.`status` IN ('active', 'canceled'));
SELECT RAISE(ABORT, 'registration: payment_status is one of unpaid, paid, refunded, waived') WHERE (OLD.`payment_status` IS NOT NEW.`payment_status`) AND NOT (NEW.`payment_status` IN ('unpaid', 'paid', 'refunded', 'waived'));
SELECT RAISE(ABORT, 'registration: payment_method is one of card, paypal, check, invoice, other') WHERE (OLD.`payment_method` IS NOT NEW.`payment_method`) AND NOT (NEW.`payment_method` IS NULL OR NEW.`payment_method` IN ('card', 'paypal', 'check', 'invoice', 'other'));
SELECT RAISE(ABORT, 'registration: total_cents is a whole number of cents, zero or more') WHERE (OLD.`total_cents` IS NOT NEW.`total_cents`) AND NOT ((typeof(NEW.`total_cents`) = 'integer' AND NEW.`total_cents` >= 0));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_registration_category_ins` BEFORE INSERT ON `registration_category` BEGIN
SELECT RAISE(ABORT, 'registration_category: kind is one of attendance, addon') WHERE NOT (NEW.`kind` IN ('attendance', 'addon'));
SELECT RAISE(ABORT, 'registration_category: active is one of 0, 1') WHERE NOT (NEW.`active` IN (0, 1));
SELECT RAISE(ABORT, 'registration_category: amount_cents is a whole number of cents, zero or more') WHERE NOT ((typeof(NEW.`amount_cents`) = 'integer' AND NEW.`amount_cents` >= 0));
SELECT RAISE(ABORT, 'registration_category: early_amount_cents is a whole number of cents, zero or more') WHERE NOT (NEW.`early_amount_cents` IS NULL OR (typeof(NEW.`early_amount_cents`) = 'integer' AND NEW.`early_amount_cents` >= 0));
SELECT RAISE(ABORT, 'registration_category: the price is $10,000 or less') WHERE NOT (NEW.amount_cents <= 1000000);
SELECT RAISE(ABORT, 'registration_category: an early price is lower than the price and comes with its end date, and neither is set alone') WHERE NOT ((NEW.early_amount_cents IS NULL AND NEW.early_until IS NULL) OR (NEW.early_amount_cents IS NOT NULL AND NEW.early_until IS NOT NULL AND NEW.early_amount_cents < NEW.amount_cents));
SELECT RAISE(ABORT, 'registration_category: a limit is a whole number from 1 to 100000, or none') WHERE NOT (NEW.capacity IS NULL OR (typeof(NEW.capacity) = 'integer' AND NEW.capacity BETWEEN 1 AND 100000));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_registration_category_upd` BEFORE UPDATE OF `kind`, `active`, `amount_cents`, `early_amount_cents`, `early_until`, `capacity` ON `registration_category` BEGIN
SELECT RAISE(ABORT, 'registration_category: kind is one of attendance, addon') WHERE (OLD.`kind` IS NOT NEW.`kind`) AND NOT (NEW.`kind` IN ('attendance', 'addon'));
SELECT RAISE(ABORT, 'registration_category: active is one of 0, 1') WHERE (OLD.`active` IS NOT NEW.`active`) AND NOT (NEW.`active` IN (0, 1));
SELECT RAISE(ABORT, 'registration_category: amount_cents is a whole number of cents, zero or more') WHERE (OLD.`amount_cents` IS NOT NEW.`amount_cents`) AND NOT ((typeof(NEW.`amount_cents`) = 'integer' AND NEW.`amount_cents` >= 0));
SELECT RAISE(ABORT, 'registration_category: early_amount_cents is a whole number of cents, zero or more') WHERE (OLD.`early_amount_cents` IS NOT NEW.`early_amount_cents`) AND NOT (NEW.`early_amount_cents` IS NULL OR (typeof(NEW.`early_amount_cents`) = 'integer' AND NEW.`early_amount_cents` >= 0));
SELECT RAISE(ABORT, 'registration_category: the price is $10,000 or less') WHERE (OLD.`amount_cents` IS NOT NEW.`amount_cents`) AND NOT (NEW.amount_cents <= 1000000);
SELECT RAISE(ABORT, 'registration_category: an early price is lower than the price and comes with its end date, and neither is set alone') WHERE (OLD.`amount_cents` IS NOT NEW.`amount_cents` OR OLD.`early_amount_cents` IS NOT NEW.`early_amount_cents` OR OLD.`early_until` IS NOT NEW.`early_until`) AND NOT ((NEW.early_amount_cents IS NULL AND NEW.early_until IS NULL) OR (NEW.early_amount_cents IS NOT NULL AND NEW.early_until IS NOT NULL AND NEW.early_amount_cents < NEW.amount_cents));
SELECT RAISE(ABORT, 'registration_category: a limit is a whole number from 1 to 100000, or none') WHERE (OLD.`capacity` IS NOT NEW.`capacity`) AND NOT (NEW.capacity IS NULL OR (typeof(NEW.capacity) = 'integer' AND NEW.capacity BETWEEN 1 AND 100000));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_registration_item_ins` BEFORE INSERT ON `registration_item` BEGIN
SELECT RAISE(ABORT, 'registration_item: amount_cents is a whole number of cents, zero or more') WHERE NOT ((typeof(NEW.`amount_cents`) = 'integer' AND NEW.`amount_cents` >= 0));
SELECT RAISE(ABORT, 'registration_item: quantity is a whole number of 1 or more') WHERE NOT (typeof(NEW.quantity) = 'integer' AND NEW.quantity >= 1);
END;
--> statement-breakpoint
CREATE TRIGGER `ck_registration_item_upd` BEFORE UPDATE OF `amount_cents`, `quantity` ON `registration_item` BEGIN
SELECT RAISE(ABORT, 'registration_item: amount_cents is a whole number of cents, zero or more') WHERE (OLD.`amount_cents` IS NOT NEW.`amount_cents`) AND NOT ((typeof(NEW.`amount_cents`) = 'integer' AND NEW.`amount_cents` >= 0));
SELECT RAISE(ABORT, 'registration_item: quantity is a whole number of 1 or more') WHERE (OLD.`quantity` IS NOT NEW.`quantity`) AND NOT (typeof(NEW.quantity) = 'integer' AND NEW.quantity >= 1);
END;
--> statement-breakpoint
CREATE TRIGGER `ck_review_ins` BEFORE INSERT ON `review` BEGIN
SELECT RAISE(ABORT, 'review: recommendation is one of accept, reject, revise') WHERE NOT (NEW.`recommendation` IS NULL OR NEW.`recommendation` IN ('accept', 'reject', 'revise'));
SELECT RAISE(ABORT, 'review: status is one of draft, submitted') WHERE NOT (NEW.`status` IN ('draft', 'submitted'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_review_upd` BEFORE UPDATE OF `recommendation`, `status` ON `review` BEGIN
SELECT RAISE(ABORT, 'review: recommendation is one of accept, reject, revise') WHERE (OLD.`recommendation` IS NOT NEW.`recommendation`) AND NOT (NEW.`recommendation` IS NULL OR NEW.`recommendation` IN ('accept', 'reject', 'revise'));
SELECT RAISE(ABORT, 'review: status is one of draft, submitted') WHERE (OLD.`status` IS NOT NEW.`status`) AND NOT (NEW.`status` IN ('draft', 'submitted'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_review_assignment_ins` BEFORE INSERT ON `review_assignment` BEGIN
SELECT RAISE(ABORT, 'review_assignment: status is one of assigned, completed') WHERE NOT (NEW.`status` IN ('assigned', 'completed'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_review_assignment_upd` BEFORE UPDATE OF `status` ON `review_assignment` BEGIN
SELECT RAISE(ABORT, 'review_assignment: status is one of assigned, completed') WHERE (OLD.`status` IS NOT NEW.`status`) AND NOT (NEW.`status` IN ('assigned', 'completed'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_review_conflict_ins` BEFORE INSERT ON `review_conflict` BEGIN
SELECT RAISE(ABORT, 'review_conflict: reason is one of author, coauthor, colleague, other') WHERE NOT (NEW.`reason` IN ('author', 'coauthor', 'colleague', 'other'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_review_conflict_upd` BEFORE UPDATE OF `reason` ON `review_conflict` BEGIN
SELECT RAISE(ABORT, 'review_conflict: reason is one of author, coauthor, colleague, other') WHERE (OLD.`reason` IS NOT NEW.`reason`) AND NOT (NEW.`reason` IN ('author', 'coauthor', 'colleague', 'other'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_review_score_ins` BEFORE INSERT ON `review_score` BEGIN
SELECT RAISE(ABORT, 'review_score: a score is inside its criterion''s scale') WHERE NOT (typeof(NEW.score) = 'integer' AND NEW.score BETWEEN (SELECT scale_min FROM rubric_criterion WHERE id = NEW.criterion_id) AND (SELECT scale_max FROM rubric_criterion WHERE id = NEW.criterion_id));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_review_score_upd` BEFORE UPDATE OF `score`, `criterion_id` ON `review_score` BEGIN
SELECT RAISE(ABORT, 'review_score: a score is inside its criterion''s scale') WHERE (OLD.`score` IS NOT NEW.`score` OR OLD.`criterion_id` IS NOT NEW.`criterion_id`) AND NOT (typeof(NEW.score) = 'integer' AND NEW.score BETWEEN (SELECT scale_min FROM rubric_criterion WHERE id = NEW.criterion_id) AND (SELECT scale_max FROM rubric_criterion WHERE id = NEW.criterion_id));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_role_grant_ins` BEFORE INSERT ON `role_grant` BEGIN
SELECT RAISE(ABORT, 'role_grant: role is one of admin, chair, reviewer, judge') WHERE NOT (NEW.`role` IN ('admin', 'chair', 'reviewer', 'judge'));
SELECT RAISE(ABORT, 'role_grant: status is one of active, revoked') WHERE NOT (NEW.`status` IN ('active', 'revoked'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_role_grant_upd` BEFORE UPDATE OF `role`, `status` ON `role_grant` BEGIN
SELECT RAISE(ABORT, 'role_grant: role is one of admin, chair, reviewer, judge') WHERE (OLD.`role` IS NOT NEW.`role`) AND NOT (NEW.`role` IN ('admin', 'chair', 'reviewer', 'judge'));
SELECT RAISE(ABORT, 'role_grant: status is one of active, revoked') WHERE (OLD.`status` IS NOT NEW.`status`) AND NOT (NEW.`status` IN ('active', 'revoked'));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_rubric_criterion_ins` BEFORE INSERT ON `rubric_criterion` BEGIN
SELECT RAISE(ABORT, 'rubric_criterion: active is one of 0, 1') WHERE NOT (NEW.`active` IN (0, 1));
SELECT RAISE(ABORT, 'rubric_criterion: the scale runs up from its minimum') WHERE NOT (NEW.scale_min < NEW.scale_max);
END;
--> statement-breakpoint
CREATE TRIGGER `ck_rubric_criterion_upd` BEFORE UPDATE OF `active`, `scale_min`, `scale_max` ON `rubric_criterion` BEGIN
SELECT RAISE(ABORT, 'rubric_criterion: active is one of 0, 1') WHERE (OLD.`active` IS NOT NEW.`active`) AND NOT (NEW.`active` IN (0, 1));
SELECT RAISE(ABORT, 'rubric_criterion: the scale runs up from its minimum') WHERE (OLD.`scale_min` IS NOT NEW.`scale_min` OR OLD.`scale_max` IS NOT NEW.`scale_max`) AND NOT (NEW.scale_min < NEW.scale_max);
END;
--> statement-breakpoint
CREATE TRIGGER `ck_trail_meeting_ins` BEFORE INSERT ON `trail_meeting` BEGIN
SELECT RAISE(ABORT, 'trail_meeting: season is one of spring, fall') WHERE NOT (NEW.`season` IN ('spring', 'fall'));
SELECT RAISE(ABORT, 'trail_meeting: virtual is one of 0, 1') WHERE NOT (NEW.`virtual` IN (0, 1));
SELECT RAISE(ABORT, 'trail_meeting: no_meeting is one of 0, 1') WHERE NOT (NEW.`no_meeting` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_trail_meeting_upd` BEFORE UPDATE OF `season`, `virtual`, `no_meeting` ON `trail_meeting` BEGIN
SELECT RAISE(ABORT, 'trail_meeting: season is one of spring, fall') WHERE (OLD.`season` IS NOT NEW.`season`) AND NOT (NEW.`season` IN ('spring', 'fall'));
SELECT RAISE(ABORT, 'trail_meeting: virtual is one of 0, 1') WHERE (OLD.`virtual` IS NOT NEW.`virtual`) AND NOT (NEW.`virtual` IN (0, 1));
SELECT RAISE(ABORT, 'trail_meeting: no_meeting is one of 0, 1') WHERE (OLD.`no_meeting` IS NOT NEW.`no_meeting`) AND NOT (NEW.`no_meeting` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_user_ins` BEFORE INSERT ON `user` BEGIN
SELECT RAISE(ABORT, 'user: email_verified is one of 0, 1') WHERE NOT (NEW.`email_verified` IN (0, 1));
END;
--> statement-breakpoint
CREATE TRIGGER `ck_user_upd` BEFORE UPDATE OF `email_verified` ON `user` BEGIN
SELECT RAISE(ABORT, 'user: email_verified is one of 0, 1') WHERE (OLD.`email_verified` IS NOT NEW.`email_verified`) AND NOT (NEW.`email_verified` IN (0, 1));
END;
