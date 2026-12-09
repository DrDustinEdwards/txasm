-- contract: flags the eight named student awards that migration 0068 left false, a data fix with no schema change that old code reads the same way
-- Migration 0068 added award.for_students, false for every award, so until each student award was ticked by hand its
-- winners could get public profile pages. These awards say in their own definition (scripts/seed-data/awards.json) that
-- they recognize graduate or undergraduate student research, or female graduate students: flag them here, by slug.
-- The Thomas S. Matney Award (postdoctoral fellows) is not a student award and is left as it is.
UPDATE `award` SET `for_students` = 1 WHERE `slug` IN ('s-e-sulkin-award', 'sarah-a-mcintire-award', 'samuel-kaplan-award', 'o-b-williams-award', 'joan-abramowitz-award', 'charlie-gauntt-award', 'orville-wyss-award', 'graduate-student-award');
