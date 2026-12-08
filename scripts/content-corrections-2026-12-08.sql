-- Content corrections from the 2026-12-08 audit: sourced fixes to live rows. Every statement names its source and checks the current wrong value; before-images are kept in fix20261208_* tables. Run by hand on the live database on 2026-12-08 after Dustin approved it (not a migration: devkit-migrations refuses a migration that updates rows). Statements are separated by the statement-breakpoint lines. Safe to run again. Undo: content-corrections-2026-12-08-undo.sql.
-- Judgment calls (Matney year, Spiro spelling, hiding the Fall 1991 newsletter, venue wording) are NOT here: see left-for-dustin.md.

-- ===== 01-award-recipients =====
-- Award recipients: names cut in half, a year that is not known, typos, grad-student institutions
-- Data fix, 2026-12-08. NOT RUN. Re-running is harmless: every WHERE also checks the current wrong value.
-- Run with the other fixes in numeric order; the undo file is the matching .undo.sql.
-- Before-images of every row this file changes go to fix20261208_award_recipient (kept on the first run only); the undo file restores from it.
-- Rows are found by award slug + year + exact current name/value (their ids are not in this repo). queries-needed.sql section 1 shows them first.
-- person_id / mentor_person_id are set to NULL where the printed name or mentor changed, so the admin people matcher links them again (the column means 'null until matched').
CREATE TABLE IF NOT EXISTS fix20261208_award_recipient AS SELECT * FROM award_recipient WHERE 0;
--> statement-breakpoint

-- Finding 5. Source: live-snapshot-2026-12-07/posts.json.l record 9 (sarah-a-mcintire-award), line: "1st - Luke Pickerill, University of Texas at Austin, Mentor: Gerald Palmer". The import split the line inside the surname.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='sarah-a-mcintire-award') AND year='2016' AND person_name='Luke' AND institution IS NULL AND mentor='ckerill, University of Texas at Austin, Mentor: Gerald Palmer') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET person_name='Luke Pickerill', institution='University of Texas at Austin', mentor='Gerald Palmer', person_id=NULL, mentor_person_id=NULL, updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='sarah-a-mcintire-award') AND year='2016' AND person_name='Luke' AND institution IS NULL AND mentor='ckerill, University of Texas at Austin, Mentor: Gerald Palmer';
--> statement-breakpoint

-- Finding 5. Source: live-snapshot-2026-12-07/posts.json.l record 11 (o-b-williams-award), line: "1st - Brittany Shapiro, Texas A&M University Health Science Center, Mentor: Jon Skare". The import split the line inside the surname.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='o-b-williams-award') AND year='2023' AND person_name='Brittany Sha' AND institution IS NULL AND mentor='ro, Texas A&M University Health Science Center, Mentor: Jon Skare') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET person_name='Brittany Shapiro', institution='Texas A&M University Health Science Center', mentor='Jon Skare', person_id=NULL, mentor_person_id=NULL, updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='o-b-williams-award') AND year='2023' AND person_name='Brittany Sha' AND institution IS NULL AND mentor='ro, Texas A&M University Health Science Center, Mentor: Jon Skare';
--> statement-breakpoint

-- Finding 5. Source: live-snapshot-2026-12-07/posts.json.l record 12 (joan-abramowitz-award), line: "2nd - Sara Ping, University of Texas at Dallas, Mentor: Kelli Palmer". The import split the line inside the surname.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='joan-abramowitz-award') AND year='2016' AND person_name='Sara' AND institution IS NULL AND mentor='ng, University of Texas at Dallas, Mentor: Kelli Palmer') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET person_name='Sara Ping', institution='University of Texas at Dallas', mentor='Kelli Palmer', person_id=NULL, mentor_person_id=NULL, updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='joan-abramowitz-award') AND year='2016' AND person_name='Sara' AND institution IS NULL AND mentor='ng, University of Texas at Dallas, Mentor: Kelli Palmer';
--> statement-breakpoint

-- Finding 5. Source: live-snapshot-2026-12-07/posts.json.l record 12 (joan-abramowitz-award), line: "1st - John Pinard, Sam Houston State University, Mentor: Todd Primm". The import split the line inside the surname.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='joan-abramowitz-award') AND year='2014' AND person_name='John' AND institution IS NULL AND mentor='nard, Sam Houston State University, Mentor: Todd Primm') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET person_name='John Pinard', institution='Sam Houston State University', mentor='Todd Primm', person_id=NULL, mentor_person_id=NULL, updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='joan-abramowitz-award') AND year='2014' AND person_name='John' AND institution IS NULL AND mentor='nard, Sam Houston State University, Mentor: Todd Primm';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 13 (charlie-gauntt-award): "4th - Trusha Parekh, University of Texas at Dallas, Mentor: Stephan Spiro". The placement went into the name.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='charlie-gauntt-award') AND year='2021' AND person_name='4th - Trusha Parekh' AND placement IS NULL) AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET person_name='Trusha Parekh', placement='4th', person_id=NULL, updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='charlie-gauntt-award') AND year='2021' AND person_name='4th - Trusha Parekh' AND placement IS NULL;
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 10 (samuel-kaplan-award): "4th - Mehul Jani, University of North Texas, Mentor: Rajeev Azad".
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='samuel-kaplan-award') AND year='2015' AND person_name='4th - Mehul Jani' AND placement IS NULL) AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET person_name='Mehul Jani', placement='4th', person_id=NULL, updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='samuel-kaplan-award') AND year='2015' AND person_name='4th - Mehul Jani' AND placement IS NULL;
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 16 (faculty-education-award) prints "Federick Baliraine, LeTourneau University"; record 14 (orville-wyss-award) prints "Frederick Baliraine" as mentor of LeTourneau students (2025, 2024, 2020 rows) and the old branch-officers page (pages-text/branch-officers.txt lines 188, 46) prints Gregory Frederick, a different person. Typo of Frederick.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='faculty-education-award') AND year='2024-2025' AND person_name='Federick Baliraine') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET person_name='Frederick Baliraine', person_id=NULL, updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='faculty-education-award') AND year='2024-2025' AND person_name='Federick Baliraine';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 12 (joan-abramowitz-award, 2025): "University of Texas Health Houston and LeTorneau University"; record 14 (orville-wyss-award) prints "LeTourneau University" for the same school.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='joan-abramowitz-award') AND year='2025' AND person_name='Reagan Chastain' AND institution='University of Texas Health Houston and LeTorneau University') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET institution='University of Texas Health Houston and LeTourneau University', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='joan-abramowitz-award') AND year='2025' AND person_name='Reagan Chastain' AND institution='University of Texas Health Houston and LeTorneau University';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 14 (orville-wyss-award, 2019): "Adey Awah, Texasm A&M University-College Station"; the same file prints "Texas A&M University-College Station" for other rows.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='orville-wyss-award') AND year='2019' AND person_name='Adey Awah' AND institution='Texasm A&M University-College Station') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET institution='Texas A&M University-College Station', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='orville-wyss-award') AND year='2019' AND person_name='Adey Awah' AND institution='Texasm A&M University-College Station';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 14 (orville-wyss-award): "Mentor: Trish Bayhnam" (2026) against "Mentor: Trish Baynham" (2025, 2023, 2022 rows of the same file) and the old branch-officers page (pages-text/branch-officers.txt line 33, Patricia Baynham, Treasurer).
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='orville-wyss-award') AND mentor='Trish Bayhnam') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET mentor='Trish Baynham', mentor_person_id=NULL, updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='orville-wyss-award') AND mentor='Trish Bayhnam';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 14 (orville-wyss-award): the 2026 rows print "St. Edwards University"; the same file's 2025 and earlier rows print "St. Edward's University", as does pages-text/branch-officers.txt line 35 (the university's own name).
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='orville-wyss-award') AND institution='St. Edwards University') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET institution='St. Edward''s University', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='orville-wyss-award') AND institution='St. Edwards University';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 12 (joan-abramowitz-award, 2026) prints "Mentor: Rietzer/Hogins" and "Mentor: Rietzer"; record 13 (charlie-gauntt-award) and record 14 prints "Larry Reitzer" (University of Texas at Dallas) for the same school.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='joan-abramowitz-award') AND year='2026' AND person_name='Erum Ahmed' AND mentor='Rietzer/Hogins') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET mentor='Reitzer/Hogins', mentor_person_id=NULL, updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='joan-abramowitz-award') AND year='2026' AND person_name='Erum Ahmed' AND mentor='Rietzer/Hogins';
--> statement-breakpoint

-- Finding 17. Same source and reason as the line above.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='joan-abramowitz-award') AND year='2026' AND person_name='Carter Pruitt' AND mentor='Rietzer') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET mentor='Reitzer', mentor_person_id=NULL, updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='joan-abramowitz-award') AND year='2026' AND person_name='Carter Pruitt' AND mentor='Rietzer';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2026-2027", line "Nina Tang, Baylor College of Medicine": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2026-27' AND person_name='Nina Tang' AND institution='Baylor College of Medicine') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2026-2027', institution='Baylor College of Medicine', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2026-27' AND person_name='Nina Tang' AND institution='Baylor College of Medicine';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2026-2027", line "Cassandra Spondike, University of Texas at San Antonio": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2026-27' AND person_name='Cassandra Spondike' AND institution='University of Texas at San Antonio') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2026-2027', institution='University of Texas at San Antonio', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2026-27' AND person_name='Cassandra Spondike' AND institution='University of Texas at San Antonio';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2025-2026", line "Gillian Brown, Texas A&M University-College Station": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2025-26' AND person_name='Gillian Brown' AND institution='Texas A&M') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2025-2026', institution='Texas A&M University-College Station', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2025-26' AND person_name='Gillian Brown' AND institution='Texas A&M';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2025-2026", line "Raquel Luna, University of Texas Heath Houston": the old page prints the year as two full years and the full institution name; the live row abbreviates both. The old page's 'Heath' is a typo of Health (record 12 prints 'University of Texas Health Houston').
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2025-26' AND person_name='Raquel Luna' AND institution='UT Health Houston') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2025-2026', institution='University of Texas Health Houston', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2025-26' AND person_name='Raquel Luna' AND institution='UT Health Houston';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2024-2025", line "Taylor Ranson, Texas State University": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2024-25' AND person_name='Taylor Ranson' AND institution='Texas State') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2024-2025', institution='Texas State University', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2024-25' AND person_name='Taylor Ranson' AND institution='Texas State';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2024-2025", line "Jessica Watts, Baylor College of Medicine": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2024-25' AND person_name='Jessica Watts' AND institution='Baylor College of Medicine') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2024-2025', institution='Baylor College of Medicine', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2024-25' AND person_name='Jessica Watts' AND institution='Baylor College of Medicine';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2023-2024", line "Brittany Shapiro, Texas A&M University-College Station": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2023-24' AND person_name='Brittany Shapiro' AND institution='Texas A&M') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2023-2024', institution='Texas A&M University-College Station', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2023-24' AND person_name='Brittany Shapiro' AND institution='Texas A&M';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2023-2024", line "Kathryn Appler, University of Texas at Austin": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2023-24' AND person_name='Kathryn Appler' AND institution='UT Austin') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2023-2024', institution='University of Texas at Austin', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2023-24' AND person_name='Kathryn Appler' AND institution='UT Austin';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2020-2021", line "Lauren Howe-Kerr, Rice University": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2020-21' AND person_name='Lauren Howe-Kerr' AND institution='Rice') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2020-2021', institution='Rice University', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2020-21' AND person_name='Lauren Howe-Kerr' AND institution='Rice';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2020-2021", line "Megan Mullis, Texas A&M University-Corpus Christi": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2020-21' AND person_name='Megan Mullis' AND institution='Texas A&M-Corpus Christi') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2020-2021', institution='Texas A&M University-Corpus Christi', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2020-21' AND person_name='Megan Mullis' AND institution='Texas A&M-Corpus Christi';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2020-2021", line "Sarah Owen, Sam Houston State University": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2020-21' AND person_name='Sarah Owen' AND institution='Sam Houston State') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2020-2021', institution='Sam Houston State University', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2020-21' AND person_name='Sarah Owen' AND institution='Sam Houston State';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2019-2020", line "April Nguyen, University of Texas Health Science Center at Houston": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2019-20' AND person_name='April Nguyen' AND institution='UTHealth Houston') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2019-2020', institution='University of Texas Health Science Center at Houston', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2019-20' AND person_name='April Nguyen' AND institution='UTHealth Houston';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2019-2020", line "Kathryn Campbell, Texas A&M University at Galveston": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2019-20' AND person_name='Kathryn Campbell' AND institution='Texas A&M-Galveston') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2019-2020', institution='Texas A&M University at Galveston', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2019-20' AND person_name='Kathryn Campbell' AND institution='Texas A&M-Galveston';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2019-2020", line "Alexandria Brown, Sam Houston State University": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2019-20' AND person_name='Alexandria Brown' AND institution='Sam Houston State') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2019-2020', institution='Sam Houston State University', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2019-20' AND person_name='Alexandria Brown' AND institution='Sam Houston State';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2018-2019", line "Kara Schoenemann, University of Texas Health Science Center at Houston": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2018-19' AND person_name='Kara Schoenemann' AND institution='UTHealth Houston') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2018-2019', institution='University of Texas Health Science Center at Houston', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2018-19' AND person_name='Kara Schoenemann' AND institution='UTHealth Houston';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2018-2019", line "Rachel Weisend, Texas A&M University-Corpus Christi": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2018-19' AND person_name='Rachel Weisend' AND institution='Texas A&M-Corpus Christi') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2018-2019', institution='Texas A&M University-Corpus Christi', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2018-19' AND person_name='Rachel Weisend' AND institution='Texas A&M-Corpus Christi';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2017-2018", line "Elisa Vesely, University of Texas Health Science Center at Houston": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2017-18' AND person_name='Elisa Vesely' AND institution='UTHealth Houston') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2017-2018', institution='University of Texas Health Science Center at Houston', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2017-18' AND person_name='Elisa Vesely' AND institution='UTHealth Houston';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2017-2018", line "Nicole Elledge, Texas A&M University-Corpus Christi": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2017-18' AND person_name='Nicole Elledge' AND institution='Texas A&M-Corpus Christi') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2017-2018', institution='Texas A&M University-Corpus Christi', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2017-18' AND person_name='Nicole Elledge' AND institution='Texas A&M-Corpus Christi';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2016-2017", line "Naomi Bier, University of Texas Health Science Center at Houston": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2016-17' AND person_name='Naomi Bier' AND institution='UTHealth Houston') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2016-2017', institution='University of Texas Health Science Center at Houston', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2016-17' AND person_name='Naomi Bier' AND institution='UTHealth Houston';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2016-2017", line "Hannah Adams, University of Texas at Dallas": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2016-17' AND person_name='Hannah Adams' AND institution='UT Dallas') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2016-2017', institution='University of Texas at Dallas', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2016-17' AND person_name='Hannah Adams' AND institution='UT Dallas';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2015-2016", line "Tetiana Hutchison, Southern Methodist University": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2015-16' AND person_name='Tetiana Hutchison' AND institution='SMU') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2015-2016', institution='Southern Methodist University', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2015-16' AND person_name='Tetiana Hutchison' AND institution='SMU';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2015-2016", line "Veronica Rowlett, University of Texas Health Science Center at Houston": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2015-16' AND person_name='Veronica Rowlett' AND institution='UTHealth Houston') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2015-2016', institution='University of Texas Health Science Center at Houston', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2015-16' AND person_name='Veronica Rowlett' AND institution='UTHealth Houston';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2014-2015", line "Alexandra Marshall, University of Texas Health Science Center at Houston": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2014-15' AND person_name='Alexandra Marshall' AND institution='UTHealth Houston') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2014-2015', institution='University of Texas Health Science Center at Houston', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2014-15' AND person_name='Alexandra Marshall' AND institution='UTHealth Houston';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2014-2015", line "Sarah Schmedes, University of North Texas Health Science Center": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2014-15' AND person_name='Sarah Schmedes' AND institution='UNT Health Science Center') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2014-2015', institution='University of North Texas Health Science Center', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2014-15' AND person_name='Sarah Schmedes' AND institution='UNT Health Science Center';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2013-2014", line "Brittany Needham, University of Texas at Austin": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2013-14' AND person_name='Brittany Needham' AND institution='UT Austin') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2013-2014', institution='University of Texas at Austin', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2013-14' AND person_name='Brittany Needham' AND institution='UT Austin';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2013-2014", line "Embriette R. Hyde, Baylor College of Medicine": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2013-14' AND person_name='Embriette R. Hyde' AND institution='Baylor College of Medicine') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2013-2014', institution='Baylor College of Medicine', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2013-14' AND person_name='Embriette R. Hyde' AND institution='Baylor College of Medicine';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2011-2012", line "Holly K. Huse, University of Texas at Austin": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2011-12' AND person_name='Holly K. Huse' AND institution='UT Austin') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2011-2012', institution='University of Texas at Austin', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2011-12' AND person_name='Holly K. Huse' AND institution='UT Austin';
--> statement-breakpoint

-- Finding 17. Source: live-snapshot-2026-12-07/posts.json.l record 15 (graduate-student-award), year heading "2011-2012", line "Mary Girard, Baylor College of Medicine": the old page prints the year as two full years and the full institution name; the live row abbreviates both.
INSERT INTO fix20261208_award_recipient SELECT * FROM award_recipient WHERE (award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2011-12' AND person_name='Mary Girard' AND institution='Baylor College of Medicine') AND id NOT IN (SELECT id FROM fix20261208_award_recipient);
--> statement-breakpoint
UPDATE award_recipient SET year='2011-2012', institution='Baylor College of Medicine', updated_at=1796745600000 WHERE award_id=(SELECT id FROM award WHERE slug='graduate-student-award') AND year='2011-12' AND person_name='Mary Girard' AND institution='Baylor College of Medicine';
--> statement-breakpoint

-- NEEDS A PERSON (not changed here, no source settles them):
--  * faculty-mentor-award: '2021-2022 Rajeev Azad, University of North Texas' appears twice (old page prints the same two rows, posts.json.l record 17; the second sits between 2020-2021 and 2018-2019, which suggests 2019-2020, but nothing printed says so).
--  * joan-abramowitz-award 2014 Jaffar Altowaileb lists himself as his own mentor in the old page (record 12); the real mentor is not on record.
--  * 'Tamarah Adair' (faculty-education-award 2025-2026) against 'Tammy Adair' (orville-wyss-award mentor): a nickname or a typo? Same for 'Wei-Chin Ho' (gauntt 2026) against 'Wen-Chin Ho' (abramowitz 2025): both are in the old page as written.
--  * 'Houston Methodist University' (abramowitz 2026 Ananya Pathak) is as the old page prints it; the institution's name is not settled by a source here.
--  * Years with no recipient (2017-2020 on most awards; 2026 rows missing on Sulkin, McIntire, Kaplan, O.B. Williams, Matney) are also missing on the old page: not awarded or not recorded cannot be told from the sources.
--  * Abramowitz and Wyss descriptions are the same sentence on the old page too (records 12 and 14).

-- ===== 02-award-bios =====
-- O.B. Williams bio: he was president in 1945 (vice president 1943-44), not 1943-44
-- Data fix, 2026-12-08. NOT RUN. Re-running is harmless: every WHERE also checks the current wrong value.
-- Run with the other fixes in numeric order; the undo file is the matching .undo.sql.
-- Before-images of every row this file changes go to fix20261208_award (kept on the first run only); the undo file restores from it.

CREATE TABLE IF NOT EXISTS fix20261208_award AS SELECT * FROM award WHERE 0;
--> statement-breakpoint

-- Finding 6. Source: Fall 1991 program (live-snapshot-2026-12-07/uploads/Fall-1991-Program-Texas-Branch-ASM.pdf, p. 16, 'OFFICERS OF THE TEXAS BRANCH', scanned, read from the page image): 1943 'S.W. Bohls / O.B. Williams', 1944 'S.W. Bohls / O.B. Williams', 1945 'O.B. Williams / MacDonald Fulton'; so Williams was vice president 1943-44 and president 1945. Old page agrees: pages-text/branch-officers.txt line 118 '1945, O.B. Williams' (President) and line 162 '1943-1944, O.B. Williams' (Vice President). The bio text is posts.json.l record 11.
-- Not changed: the Sarah A. McIntire bio says Lifetime Achievement 2016, the Lifetime Achievement list says 2015 (both are on the old site, posts.json.l records 9 and 19): no source settles it, see needs-a-person.
INSERT INTO fix20261208_award SELECT * FROM award WHERE (slug='o-b-williams-award' AND instr(namesake_bio,'from 1943 to 1944')>0) AND id NOT IN (SELECT id FROM fix20261208_award);
--> statement-breakpoint
UPDATE award SET namesake_bio=REPLACE(namesake_bio,'from 1943 to 1944','in 1945'), updated_at=1796745600000 WHERE slug='o-b-williams-award' AND instr(namesake_bio,'from 1943 to 1944')>0;
--> statement-breakpoint


-- ===== 03-trail-fall-2026 =====
-- Trail: add the Fall 2026 meeting, Houston (finding 3). Data fix, 2026-12-08. NOT RUN. Re-running is harmless (NOT EXISTS).
-- Sources: old home page (live-snapshot-2026-12-07/pages-text/22-2.txt lines 2-4: 'Texas Branch ASM Fall Meeting / Oct 15 - 17, 2026 / Houston');
-- Fall 2026 program (uploads/Fall-2026-Program-Texas-Branch-ASM.pdf, 'Venue, Parking & Walking Directions', BioScience Research Collaborative, 6500 Main St., Houston, TX 77030);
-- the live /meetings edition 'fall-2026' (Houston, TX, October 15-17, 2026). Not a joint meeting: no note.
INSERT INTO trail_meeting (id, year, season, city_id, virtual, no_meeting, note, note_href, created_at, updated_at)
SELECT 'a12bd1bd-dc60-414e-bbc8-c972a45c7ba4', 2026, 'fall', (SELECT id FROM trail_city WHERE name='Houston'), 0, 0, NULL, NULL, 1796745600000, 1796745600000
WHERE NOT EXISTS (SELECT 1 FROM trail_meeting WHERE year=2026 AND season='fall')
  AND EXISTS (SELECT 1 FROM trail_city WHERE name='Houston');
--> statement-breakpoint
-- If the first SELECT in queries-needed.sql section 3 shows a Fall 2026 row already (for example with no city), do not run this; set its city_id instead.
-- Note: the wrong '1987, Houston, 27th ICAAC' entry is not in D1: the national list is app/lib/trail-data.json (code change on branch local/fix-content).

-- ===== 04-newsletter-editors =====
-- Newsletter editors for the seven newsletters that show none
-- Data fix, 2026-12-08. NOT RUN. Re-running is harmless: every WHERE also checks the current wrong value.
-- Run with the other fixes in numeric order; the undo file is the matching .undo.sql.
-- Before-images of every row this file changes go to fix20261208_document (kept on the first run only); the undo file restores from it.

CREATE TABLE IF NOT EXISTS fix20261208_document AS SELECT * FROM document WHERE 0;
--> statement-breakpoint

-- Finding 7. Source: live-snapshot-2026-12-07/pages-text/newsletters.txt line 6 'Ed. G. Roland Vela'; the PDF (uploads/Fall-1988-Newsletter-Texas-Branch-ASM.pdf, text line 42) prints 'NEWSLETTER EDITOR: Roland Vela' and line 179 'Dr. Roland Vela was appointed as the new editor of the Newsletter'.
INSERT INTO fix20261208_document SELECT * FROM document WHERE (category='newsletter' AND slug='fall-1988-newsletter' AND (editor IS NULL OR editor='')) AND id NOT IN (SELECT id FROM fix20261208_document);
--> statement-breakpoint
UPDATE document SET editor='G. Roland Vela', updated_at=1796745600000 WHERE category='newsletter' AND slug='fall-1988-newsletter' AND (editor IS NULL OR editor='');
--> statement-breakpoint

-- Finding 7. Source: live-snapshot-2026-12-07/pages-text/newsletters.txt line 8; PDF (Fall-1987-Newsletter..., text line 52) 'NEWSLETTER EDITOR: Dr. A. Joanne Bednarz-Prashad'.
INSERT INTO fix20261208_document SELECT * FROM document WHERE (category='newsletter' AND slug='fall-1987-newsletter' AND (editor IS NULL OR editor='')) AND id NOT IN (SELECT id FROM fix20261208_document);
--> statement-breakpoint
UPDATE document SET editor='A. Joanne Bednarz-Prashad', updated_at=1796745600000 WHERE category='newsletter' AND slug='fall-1987-newsletter' AND (editor IS NULL OR editor='');
--> statement-breakpoint

-- Finding 7. Source: live-snapshot-2026-12-07/pages-text/newsletters.txt line 10; PDF (Spring-1983-Newsletter..., text line 306) 'Newsletter Editor Mimi Goldschmidt'.
INSERT INTO fix20261208_document SELECT * FROM document WHERE (category='newsletter' AND slug='spring-1983-newsletter' AND (editor IS NULL OR editor='')) AND id NOT IN (SELECT id FROM fix20261208_document);
--> statement-breakpoint
UPDATE document SET editor='Millicent Goldschmidt', updated_at=1796745600000 WHERE category='newsletter' AND slug='spring-1983-newsletter' AND (editor IS NULL OR editor='');
--> statement-breakpoint

-- Finding 7. Source: live-snapshot-2026-12-07/pages-text/newsletters.txt line 12; PDF (Spring-1981-Newsletter..., text line 174) 'Newsletter Editor A. J. Bednarz-Prashad'.
INSERT INTO fix20261208_document SELECT * FROM document WHERE (category='newsletter' AND slug='spring-1981-newsletter' AND (editor IS NULL OR editor='')) AND id NOT IN (SELECT id FROM fix20261208_document);
--> statement-breakpoint
UPDATE document SET editor='A. Joanne Bednarz-Prashad', updated_at=1796745600000 WHERE category='newsletter' AND slug='spring-1981-newsletter' AND (editor IS NULL OR editor='');
--> statement-breakpoint

-- Finding 7. Source: live-snapshot-2026-12-07/pages-text/newsletters.txt line 14; PDF (Fall-1971-Newsletter..., text line 632) 'Newsletter Editor--David Giron'.
INSERT INTO fix20261208_document SELECT * FROM document WHERE (category='newsletter' AND slug='fall-1971-newsletter' AND (editor IS NULL OR editor='')) AND id NOT IN (SELECT id FROM fix20261208_document);
--> statement-breakpoint
UPDATE document SET editor='David J. Giron', updated_at=1796745600000 WHERE category='newsletter' AND slug='fall-1971-newsletter' AND (editor IS NULL OR editor='');
--> statement-breakpoint

-- Finding 7. Source: live-snapshot-2026-12-07/pages-text/newsletters.txt line 16; PDF (Fall-1967-Newsletter..., text line 495) records Ralph J. Hervey's resignation as editor and 'Sam Black, Ph.D., had officially been appointed to replace Mr. Hervey'.
INSERT INTO fix20261208_document SELECT * FROM document WHERE (category='newsletter' AND slug='fall-1967-newsletter' AND (editor IS NULL OR editor='')) AND id NOT IN (SELECT id FROM fix20261208_document);
--> statement-breakpoint
UPDATE document SET editor='Sam H. Black', updated_at=1796745600000 WHERE category='newsletter' AND slug='fall-1967-newsletter' AND (editor IS NULL OR editor='');
--> statement-breakpoint

-- Finding 7. Source: live-snapshot-2026-12-07/pages-text/newsletters.txt line 18; PDF (Spring-1966-Newsletter..., text line 227) 'Newsletter Editor: Ralph J. Hervey'.
INSERT INTO fix20261208_document SELECT * FROM document WHERE (category='newsletter' AND slug='spring-1966-newsletter' AND (editor IS NULL OR editor='')) AND id NOT IN (SELECT id FROM fix20261208_document);
--> statement-breakpoint
UPDATE document SET editor='Ralph J. Hervey', updated_at=1796745600000 WHERE category='newsletter' AND slug='spring-1966-newsletter' AND (editor IS NULL OR editor='');
--> statement-breakpoint

-- Fall 1991 already shows 'G. Roland Vela' (old page line 4); left as is. See 05 for that entry.

-- ===== 06-officers =====
-- Officers page: vice-president year labels, S.E. Sulkin, one spelling per institution
-- Data fix, 2026-12-08. NOT RUN. Re-running is harmless: every WHERE also checks the current wrong value.
-- Run with the other fixes in numeric order; the undo file is the matching .undo.sql.
-- Before-images of every row this file changes go to fix20261208_branch_officer (kept on the first run only); the undo file restores from it.
-- Rows are found by section/role/name/term text. Ids of the rows added by the earlier round-2 script are not needed here.
CREATE TABLE IF NOT EXISTS fix20261208_branch_officer AS SELECT * FROM branch_officer WHERE 0;
--> statement-breakpoint

-- Finding 15 (VP/president 'overlap'). Old page: pages-text/branch-officers.txt line 121 '1991, Mary Pat Moyer'. Fall 1991 program (uploads/Fall-1991-Program-Texas-Branch-ASM.pdf, pp. 16-19, 'OFFICERS OF THE TEXAS BRANCH', scanned; read from the page images), year 1990-91: 'Jim Walker / Mary Pat Moyer' (president / vice-president). The single year on the old Vice President rows is the END year of the 1 July to 30 June term the vice-president (president-elect) served alongside the president of that year, so '1991' read as a calendar year looks like an overlap with the next president's term. Relabelled to the term it is.
INSERT INTO fix20261208_branch_officer SELECT * FROM branch_officer WHERE (section='past' AND role='Vice President' AND name='Mary Pat Moyer' AND term='1991') AND id NOT IN (SELECT id FROM fix20261208_branch_officer);
--> statement-breakpoint
UPDATE branch_officer SET term='1990-1991', updated_at=1796745600000 WHERE section='past' AND role='Vice President' AND name='Mary Pat Moyer' AND term='1991';
--> statement-breakpoint

-- Finding 15 (VP/president 'overlap'). Old page: pages-text/branch-officers.txt line 122 '1990, James Walker'. Fall 1991 program (uploads/Fall-1991-Program-Texas-Branch-ASM.pdf, pp. 16-19, 'OFFICERS OF THE TEXAS BRANCH', scanned; read from the page images), year 1989-90: 'Joanne Prashad / Jim Walker' (president / vice-president). The single year on the old Vice President rows is the END year of the 1 July to 30 June term the vice-president (president-elect) served alongside the president of that year, so '1990' read as a calendar year looks like an overlap with the next president's term. Relabelled to the term it is.
INSERT INTO fix20261208_branch_officer SELECT * FROM branch_officer WHERE (section='past' AND role='Vice President' AND name='James Walker' AND term='1990') AND id NOT IN (SELECT id FROM fix20261208_branch_officer);
--> statement-breakpoint
UPDATE branch_officer SET term='1989-1990', updated_at=1796745600000 WHERE section='past' AND role='Vice President' AND name='James Walker' AND term='1990';
--> statement-breakpoint

-- Finding 15 (VP/president 'overlap'). Old page: pages-text/branch-officers.txt line 123 '1989, A. Joanne Bednarz-Prashad'. Fall 1991 program (uploads/Fall-1991-Program-Texas-Branch-ASM.pdf, pp. 16-19, 'OFFICERS OF THE TEXAS BRANCH', scanned; read from the page images), year 1988-89: 'Tom Huber / Joanne Prashad' (president / vice-president). The single year on the old Vice President rows is the END year of the 1 July to 30 June term the vice-president (president-elect) served alongside the president of that year, so '1989' read as a calendar year looks like an overlap with the next president's term. Relabelled to the term it is.
INSERT INTO fix20261208_branch_officer SELECT * FROM branch_officer WHERE (section='past' AND role='Vice President' AND name='A. Joanne Bednarz-Prashad' AND term='1989') AND id NOT IN (SELECT id FROM fix20261208_branch_officer);
--> statement-breakpoint
UPDATE branch_officer SET term='1988-1989', updated_at=1796745600000 WHERE section='past' AND role='Vice President' AND name='A. Joanne Bednarz-Prashad' AND term='1989';
--> statement-breakpoint

-- Finding 15 (VP/president 'overlap'). Old page: pages-text/branch-officers.txt line 124 '1988, Thomas Huber'. Fall 1991 program (uploads/Fall-1991-Program-Texas-Branch-ASM.pdf, pp. 16-19, 'OFFICERS OF THE TEXAS BRANCH', scanned; read from the page images), year 1987-88: 'Charles Gauntt / Tom Huber' (president / vice-president). The single year on the old Vice President rows is the END year of the 1 July to 30 June term the vice-president (president-elect) served alongside the president of that year, so '1988' read as a calendar year looks like an overlap with the next president's term. Relabelled to the term it is.
INSERT INTO fix20261208_branch_officer SELECT * FROM branch_officer WHERE (section='past' AND role='Vice President' AND name='Thomas Huber' AND term='1988') AND id NOT IN (SELECT id FROM fix20261208_branch_officer);
--> statement-breakpoint
UPDATE branch_officer SET term='1987-1988', updated_at=1796745600000 WHERE section='past' AND role='Vice President' AND name='Thomas Huber' AND term='1988';
--> statement-breakpoint

-- Finding 15 (VP/president 'overlap'). Old page: pages-text/branch-officers.txt line 125 '1987, Charles Gauntt'. Fall 1991 program (uploads/Fall-1991-Program-Texas-Branch-ASM.pdf, pp. 16-19, 'OFFICERS OF THE TEXAS BRANCH', scanned; read from the page images), year 1986-87: 'Rex Moyer / Charles Gauntt' (president / vice-president). The single year on the old Vice President rows is the END year of the 1 July to 30 June term the vice-president (president-elect) served alongside the president of that year, so '1987' read as a calendar year looks like an overlap with the next president's term. Relabelled to the term it is.
INSERT INTO fix20261208_branch_officer SELECT * FROM branch_officer WHERE (section='past' AND role='Vice President' AND name='Charles Gauntt' AND term='1987') AND id NOT IN (SELECT id FROM fix20261208_branch_officer);
--> statement-breakpoint
UPDATE branch_officer SET term='1986-1987', updated_at=1796745600000 WHERE section='past' AND role='Vice President' AND name='Charles Gauntt' AND term='1987';
--> statement-breakpoint

-- Finding 15 (VP/president 'overlap'). Old page: pages-text/branch-officers.txt line 126 '1986, Rex Moyer'. Fall 1991 program (uploads/Fall-1991-Program-Texas-Branch-ASM.pdf, pp. 16-19, 'OFFICERS OF THE TEXAS BRANCH', scanned; read from the page images), year 1985-86: 'A.S. Kester / Rex Moyer' (president / vice-president). The single year on the old Vice President rows is the END year of the 1 July to 30 June term the vice-president (president-elect) served alongside the president of that year, so '1986' read as a calendar year looks like an overlap with the next president's term. Relabelled to the term it is.
INSERT INTO fix20261208_branch_officer SELECT * FROM branch_officer WHERE (section='past' AND role='Vice President' AND name='Rex Moyer' AND term='1986') AND id NOT IN (SELECT id FROM fix20261208_branch_officer);
--> statement-breakpoint
UPDATE branch_officer SET term='1985-1986', updated_at=1796745600000 WHERE section='past' AND role='Vice President' AND name='Rex Moyer' AND term='1986';
--> statement-breakpoint

-- Finding 15 (VP/president 'overlap'). Old page: pages-text/branch-officers.txt line 127 '1985, A. Stephen Kester'. Fall 1991 program (uploads/Fall-1991-Program-Texas-Branch-ASM.pdf, pp. 16-19, 'OFFICERS OF THE TEXAS BRANCH', scanned; read from the page images), year 1984-85: 'L. Joe Berry / A.S. Kester' (president / vice-president). The single year on the old Vice President rows is the END year of the 1 July to 30 June term the vice-president (president-elect) served alongside the president of that year, so '1985' read as a calendar year looks like an overlap with the next president's term. Relabelled to the term it is.
INSERT INTO fix20261208_branch_officer SELECT * FROM branch_officer WHERE (section='past' AND role='Vice President' AND name='A. Stephen Kester' AND term='1985') AND id NOT IN (SELECT id FROM fix20261208_branch_officer);
--> statement-breakpoint
UPDATE branch_officer SET term='1984-1985', updated_at=1796745600000 WHERE section='past' AND role='Vice President' AND name='A. Stephen Kester' AND term='1985';
--> statement-breakpoint

-- Finding 15 (VP/president 'overlap'). Old page: pages-text/branch-officers.txt line 128 '1984, L. Joe Berry'. Fall 1991 program (uploads/Fall-1991-Program-Texas-Branch-ASM.pdf, pp. 16-19, 'OFFICERS OF THE TEXAS BRANCH', scanned; read from the page images), year 1983-84: 'David N. McMurray / L. Joe Berry' (president / vice-president). The single year on the old Vice President rows is the END year of the 1 July to 30 June term the vice-president (president-elect) served alongside the president of that year, so '1984' read as a calendar year looks like an overlap with the next president's term. Relabelled to the term it is.
INSERT INTO fix20261208_branch_officer SELECT * FROM branch_officer WHERE (section='past' AND role='Vice President' AND name='L. Joe Berry' AND term='1984') AND id NOT IN (SELECT id FROM fix20261208_branch_officer);
--> statement-breakpoint
UPDATE branch_officer SET term='1983-1984', updated_at=1796745600000 WHERE section='past' AND role='Vice President' AND name='L. Joe Berry' AND term='1984';
--> statement-breakpoint

-- Finding 15 (VP/president 'overlap'). Old page: pages-text/branch-officers.txt line 129 '1983, David N. McMurray'. Fall 1991 program (uploads/Fall-1991-Program-Texas-Branch-ASM.pdf, pp. 16-19, 'OFFICERS OF THE TEXAS BRANCH', scanned; read from the page images), year 1982-83: 'William McDonald / David N. McMurray' (president / vice-president). The single year on the old Vice President rows is the END year of the 1 July to 30 June term the vice-president (president-elect) served alongside the president of that year, so '1983' read as a calendar year looks like an overlap with the next president's term. Relabelled to the term it is.
INSERT INTO fix20261208_branch_officer SELECT * FROM branch_officer WHERE (section='past' AND role='Vice President' AND name='David N. McMurray' AND term='1983') AND id NOT IN (SELECT id FROM fix20261208_branch_officer);
--> statement-breakpoint
UPDATE branch_officer SET term='1982-1983', updated_at=1796745600000 WHERE section='past' AND role='Vice President' AND name='David N. McMurray' AND term='1983';
--> statement-breakpoint

-- Finding 15 (VP/president 'overlap'). Old page: pages-text/branch-officers.txt line 130 '1982, William C. McDonald'. Fall 1991 program (uploads/Fall-1991-Program-Texas-Branch-ASM.pdf, pp. 16-19, 'OFFICERS OF THE TEXAS BRANCH', scanned; read from the page images), year 1981-82: 'Johnny Peterson / William McDonald' (president / vice-president). The single year on the old Vice President rows is the END year of the 1 July to 30 June term the vice-president (president-elect) served alongside the president of that year, so '1982' read as a calendar year looks like an overlap with the next president's term. Relabelled to the term it is.
INSERT INTO fix20261208_branch_officer SELECT * FROM branch_officer WHERE (section='past' AND role='Vice President' AND name='William C. McDonald' AND term='1982') AND id NOT IN (SELECT id FROM fix20261208_branch_officer);
--> statement-breakpoint
UPDATE branch_officer SET term='1981-1982', updated_at=1796745600000 WHERE section='past' AND role='Vice President' AND name='William C. McDonald' AND term='1982';
--> statement-breakpoint

-- Finding 15 (VP/president 'overlap'). Old page: pages-text/branch-officers.txt line 131 '1981, Johnny Peterson'. Fall 1991 program (uploads/Fall-1991-Program-Texas-Branch-ASM.pdf, pp. 16-19, 'OFFICERS OF THE TEXAS BRANCH', scanned; read from the page images), year 1980-81: 'Millicent Goldschmidt / Johnny Peterson' (president / vice-president). The single year on the old Vice President rows is the END year of the 1 July to 30 June term the vice-president (president-elect) served alongside the president of that year, so '1981' read as a calendar year looks like an overlap with the next president's term. Relabelled to the term it is.
INSERT INTO fix20261208_branch_officer SELECT * FROM branch_officer WHERE (section='past' AND role='Vice President' AND name='Johnny Peterson' AND term='1981') AND id NOT IN (SELECT id FROM fix20261208_branch_officer);
--> statement-breakpoint
UPDATE branch_officer SET term='1980-1981', updated_at=1796745600000 WHERE section='past' AND role='Vice President' AND name='Johnny Peterson' AND term='1981';
--> statement-breakpoint

-- Finding 15 (VP/president 'overlap'). Old page had 'Millicent Goldschmidt' on this row (pages-text/branch-officers.txt line 132); the round-2 script already renamed it to Charlotte Parker (id 82da72cd-ff6b-4444-a8fa-4d8574f2b5ed). Fall 1991 program (uploads/Fall-1991-Program-Texas-Branch-ASM.pdf, pp. 16-19, 'OFFICERS OF THE TEXAS BRANCH', scanned; read from the page images), year 1979-80: 'Tom Matney / Charlotte Parker' (president / vice-president). The single year on the old Vice President rows is the END year of the 1 July to 30 June term the vice-president (president-elect) served alongside the president of that year, so '1980' read as a calendar year looks like an overlap with the next president's term. Relabelled to the term it is.
INSERT INTO fix20261208_branch_officer SELECT * FROM branch_officer WHERE (section='past' AND role='Vice President' AND name='Charlotte Parker' AND term='1980') AND id NOT IN (SELECT id FROM fix20261208_branch_officer);
--> statement-breakpoint
UPDATE branch_officer SET term='1979-1980', updated_at=1796745600000 WHERE section='past' AND role='Vice President' AND name='Charlotte Parker' AND term='1980';
--> statement-breakpoint

-- Finding 15 (VP/president 'overlap'). Old page: pages-text/branch-officers.txt line 133 '1979, Thomas Matney'. Fall 1991 program (uploads/Fall-1991-Program-Texas-Branch-ASM.pdf, pp. 16-19, 'OFFICERS OF THE TEXAS BRANCH', scanned; read from the page images), year 1978-79: 'B. G. Foster / Tom Matney' (president / vice-president). The single year on the old Vice President rows is the END year of the 1 July to 30 June term the vice-president (president-elect) served alongside the president of that year, so '1979' read as a calendar year looks like an overlap with the next president's term. Relabelled to the term it is.
INSERT INTO fix20261208_branch_officer SELECT * FROM branch_officer WHERE (section='past' AND role='Vice President' AND name='Thomas Matney' AND term='1979') AND id NOT IN (SELECT id FROM fix20261208_branch_officer);
--> statement-breakpoint
UPDATE branch_officer SET term='1978-1979', updated_at=1796745600000 WHERE section='past' AND role='Vice President' AND name='Thomas Matney' AND term='1979';
--> statement-breakpoint

-- Finding 6 / 15 (Sulkin). Fall 1991 program (uploads/Fall-1991-Program-Texas-Branch-ASM.pdf, pp. 16-19, 'OFFICERS OF THE TEXAS BRANCH', scanned; read from the page images): 1951 'S.E. Sulkin / Mrs. E.B.M. Cook' (president), 1950 'C.E. Lankford / S.E. Sulkin' (vice-president): the printed name is the initials 'S.E. Sulkin', not 'Sara E.'. The old page (pages-text/branch-officers.txt lines 112 and 156) has 'Sara E. Sulkin', which is a transcription of those initials. The award bio (posts.json.l record 8) names Dr. S. Edward Sulkin; the officer table never spells out the first name, so only the initials are used here.
INSERT INTO fix20261208_branch_officer SELECT * FROM branch_officer WHERE (section='past' AND name='Sara E. Sulkin') AND id NOT IN (SELECT id FROM fix20261208_branch_officer);
--> statement-breakpoint
UPDATE branch_officer SET name='S.E. Sulkin', updated_at=1796745600000 WHERE section='past' AND name='Sara E. Sulkin';
--> statement-breakpoint

-- Finding 15 (institution spellings). Source: pages-text/branch-officers.txt line 66 prints 'Texas Tech University Health Sciences Center' (Kendra Rumbaugh, president 2013-2014); line 51 (advisory board) prints 'Health Science Center'. Same person, same school: the plural is the school's name and the form used on the president row.
INSERT INTO fix20261208_branch_officer SELECT * FROM branch_officer WHERE (name='Kendra Rumbaugh' AND affiliation IN ('Texas Tech University Health Science Center','TTU Health Sciences Center')) AND id NOT IN (SELECT id FROM fix20261208_branch_officer);
--> statement-breakpoint
UPDATE branch_officer SET affiliation='Texas Tech University Health Sciences Center', updated_at=1796745600000 WHERE name='Kendra Rumbaugh' AND affiliation IN ('Texas Tech University Health Science Center','TTU Health Sciences Center');
--> statement-breakpoint

-- Finding 15 (institution spellings). Source: pages-text/branch-officers.txt lines 63 and 67 print 'Sam Houston State University' for the same school; the live rows with the short form say 'Sam Houston State'.
INSERT INTO fix20261208_branch_officer SELECT * FROM branch_officer WHERE (section='past' AND affiliation='Sam Houston State') AND id NOT IN (SELECT id FROM fix20261208_branch_officer);
--> statement-breakpoint
UPDATE branch_officer SET affiliation='Sam Houston State University', updated_at=1796745600000 WHERE section='past' AND affiliation='Sam Houston State';
--> statement-breakpoint

-- Finding 15 (institution spellings). Source: pages-text/branch-officers.txt lines 64 and 82 print 'University of North Texas'.
INSERT INTO fix20261208_branch_officer SELECT * FROM branch_officer WHERE (section='past' AND affiliation='UNT') AND id NOT IN (SELECT id FROM fix20261208_branch_officer);
--> statement-breakpoint
UPDATE branch_officer SET affiliation='University of North Texas', updated_at=1796745600000 WHERE section='past' AND affiliation='UNT';
--> statement-breakpoint

-- Finding 15 (institution spellings). Source: pages-text/branch-officers.txt lines 101 and 103 print 'Texas Department of Health'.
INSERT INTO fix20261208_branch_officer SELECT * FROM branch_officer WHERE (section='past' AND affiliation='Texas Dept of Health') AND id NOT IN (SELECT id FROM fix20261208_branch_officer);
--> statement-breakpoint
UPDATE branch_officer SET affiliation='Texas Department of Health', updated_at=1796745600000 WHERE section='past' AND affiliation='Texas Dept of Health';
--> statement-breakpoint

-- FALSE / NOT CHANGED (explained):
--  * 'VP overlaps president 1979-1991': a president-elect serves the year before taking office (T91), so the VP row and the next president's row never overlap once the VP label is the term (above).
--  * 'VP 1969-1971 Hervey and VP 1971 Jurtshuk overlap': T91 note 3, 'Resigned Summer 1971', and the Fall 1971 newsletter masthead (Vice-President Dr. Peter Jurtshuk): both served in 1971. Presidents 1968-69 Davis, 1969 Guthrie, 1969-71 Rode: T91 notes 1 and 2 ('Resigned Spring 1969', 'Resigned Summer 1969'); Hervey was acting vice-president and never president. The page is right.
--  * 'Parker is VP but Goldschmidt is the next president': T91 1979-80 'Tom Matney / Charlotte Parker', 1980-81 'Millicent Goldschmidt / Johnny Peterson': Parker was VP and Goldschmidt was not elected VP. No row to add.
--  * Current officers' 'since' years: Baynham 2021, Cody 2019, Kaplan 2021 are already set (officer-terms-other-offices.sql, run 2026-12-07) and Kirienko/Masuoka 2025-2027; the Current officers cards do not print them (app/routes/branch-officers.tsx). Edwards (Archivist): no source.
-- NEEDS A PERSON (no source settles them):
--  * President/VP 1992-1995: Fall 1991 program p. 2 prints Moyer 'one year term ends 920630' and McBride as president-elect; the live rows say McBride president 1993-1995 and the president-elect rule (2-year terms from odd years) would make Moyer 1991-1993. Printed source and rule disagree; also the president 1995-1997 is unnamed on the old page (line 75 '1995-1996').
--  * Secretary 'Dates not recorded Stephen Mattingly', Secretary 1993-2002 and 2005-2006, Councilor 1994-1997/1997-2003/2005-2006/1982-1983, Alternate Councilor 1998-2004/2007-2010, Editor gaps: nothing printed in the archive covers them (officers-research-2026-12-07.md).
--  * 'Thomas Stull Matney' (Secretary 1984-1992 row, old page line 171) against 'Thomas Matney' (Treasurer, line 190): same man (T91 prints 'Tom Matney' for both); which spelling to keep is a style call.
--  * Gregory Frederick, alternate councilor 2010-2011 with 'University of Mary Hardin-Baylor' and treasurer with LeTourneau: both are on the old page (lines 230, 188); he may have moved. 'Texas A&M' against 'Texas A&M University-College Station'/'University' rows: the old page itself prints both.

-- ===== 07-abstract-affiliation-fall-2010 =====
-- Fall 2010 abstract 13 ("Characterization of the Pseudomonas aeruginosa transcriptional response to phenylalanine and tyrosine"): add the one printed affiliation. Data fix, 2026-12-08. NOT RUN. Re-running is harmless.
-- Source: Fall 2010 book (live-snapshot-2026-12-07/uploads/Fall-2010-Abstracts-Texas-Branch-ASM.pdf, pdftotext -layout line 246): "Gregory C. Palmer,* Kelli L. Palmer, Peter A. Jorth and Marvin Whiteley, University of Texas". Printed as 'University of Texas' (not UT Austin); all four authors share it.
-- Abstract id from the live site: /meetings/fall-2010/abstracts/81d82e6b-2b3d-4845-a503-6dab41e08a7c
-- Finding 12 as written ("nine abstracts lost their authors") is FALSE: all nine have their authors on the live site; the other eight books print no affiliation at all for them (see queries-needed.sql, nothing to add).
INSERT INTO affiliation (id, abstract_id, ordinal, institution)
SELECT '8b632067-7b74-4d5a-9450-93b4de5e481b', '81d82e6b-2b3d-4845-a503-6dab41e08a7c', 1, 'University of Texas'
WHERE EXISTS (SELECT 1 FROM abstract WHERE id='81d82e6b-2b3d-4845-a503-6dab41e08a7c') AND NOT EXISTS (SELECT 1 FROM affiliation WHERE abstract_id='81d82e6b-2b3d-4845-a503-6dab41e08a7c');
--> statement-breakpoint
INSERT INTO author_affiliation (author_id, affiliation_id)
SELECT a.id, '8b632067-7b74-4d5a-9450-93b4de5e481b' FROM author a WHERE a.abstract_id='81d82e6b-2b3d-4845-a503-6dab41e08a7c' AND EXISTS (SELECT 1 FROM affiliation WHERE id='8b632067-7b74-4d5a-9450-93b4de5e481b')
  AND NOT EXISTS (SELECT 1 FROM author_affiliation x WHERE x.author_id=a.id AND x.affiliation_id='8b632067-7b74-4d5a-9450-93b4de5e481b');
--> statement-breakpoint

-- ===== 08-abstract-hyphens =====
-- Abstracts: line-break hyphens left inside words ("single- cell" -> "single-cell")
-- Data fix, 2026-12-08. NOT RUN. Re-running is harmless: every WHERE also checks the current wrong value.
-- Run with the other fixes in numeric order; the undo file is the matching .undo.sql.
-- Before-images of every row this file changes go to fix20261208_abstract_hyphens (kept on the first run only); the undo file restores from it.
-- WHAT THIS CHANGES: only pairs that (a) sit in the live text as 'word- next' and (b) are a LINE BREAK in the printed book (pdftotext -raw shows 'word-' at the end of a line and 'next' at the start of the next). The space is removed and the hyphen kept: every pair below is a real compound (single-cell, wild-type, Gram-positive, gene names) as far as the book shows.
-- NOT TOUCHED: suspended hyphens ('pre- and post-', 'mono- or', '12- and 24-'), and every 'word- next' that the book prints on one line with the space (140 occurrences: the book's own spelling).
-- Each abstract is one UPDATE keyed on its id (from the live site's /meetings/<slug>/abstracts/<id>), and every REPLACE names the full pair, so a real hyphenated word is never touched.
CREATE TABLE IF NOT EXISTS fix20261208_abstract_hyphens AS SELECT * FROM abstract WHERE 0;
--> statement-breakpoint

-- fall-2010 (no code) /meetings/fall-2010/abstracts/193c00e3-8233-4a5a-8c60-e364cba9854d
-- Pairs: non- LSMMG -> non-LSMMG
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='193c00e3-8233-4a5a-8c60-e364cba9854d' AND (instr(body_text,'non- LSMMG')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'non- LSMMG','non-LSMMG'), updated_at=1796745600000 WHERE id='193c00e3-8233-4a5a-8c60-e364cba9854d' AND (instr(body_text,'non- LSMMG')>0);
--> statement-breakpoint

-- fall-2010 3 /meetings/fall-2010/abstracts/24bc484a-5889-45d2-a26d-146242dd106c
-- Pairs: 27- 267). -> 27-267).
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='24bc484a-5889-45d2-a26d-146242dd106c' AND (instr(body_text,'27- 267).')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'27- 267).','27-267).'), updated_at=1796745600000 WHERE id='24bc484a-5889-45d2-a26d-146242dd106c' AND (instr(body_text,'27- 267).')>0);
--> statement-breakpoint

-- fall-2010 16 /meetings/fall-2010/abstracts/80d48526-3e88-437a-a6d2-3175cf42e8a3
-- Pairs: coli- pretreated, -> coli-pretreated,
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='80d48526-3e88-437a-a6d2-3175cf42e8a3' AND (instr(body_text,'coli- pretreated,')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'coli- pretreated,','coli-pretreated,'), updated_at=1796745600000 WHERE id='80d48526-3e88-437a-a6d2-3175cf42e8a3' AND (instr(body_text,'coli- pretreated,')>0);
--> statement-breakpoint

-- fall-2010 18 /meetings/fall-2010/abstracts/85fdfd74-0422-49ac-be2c-00a1dccc0ceb
-- Pairs: psrP- secY2A2</em> -> psrP-secY2A2</em>
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='85fdfd74-0422-49ac-be2c-00a1dccc0ceb' AND (instr(body_text,'psrP- secY2A2</em>')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'psrP- secY2A2</em>','psrP-secY2A2</em>'), updated_at=1796745600000 WHERE id='85fdfd74-0422-49ac-be2c-00a1dccc0ceb' AND (instr(body_text,'psrP- secY2A2</em>')>0);
--> statement-breakpoint

-- fall-2010 30 /meetings/fall-2010/abstracts/84525eea-18fe-45e6-848f-e5e21c8595dd
-- Pairs: 4- 7 -> 4-7
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='84525eea-18fe-45e6-848f-e5e21c8595dd' AND (instr(body_text,'4- 7')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'4- 7','4-7'), updated_at=1796745600000 WHERE id='84525eea-18fe-45e6-848f-e5e21c8595dd' AND (instr(body_text,'4- 7')>0);
--> statement-breakpoint

-- fall-2014 SES4 /meetings/fall-2014/abstracts/eeb936c4-cf81-4981-8a11-14a35ff81671
-- Pairs: Jensen- Shannon -> Jensen-Shannon
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='eeb936c4-cf81-4981-8a11-14a35ff81671' AND (instr(body_text,'Jensen- Shannon')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'Jensen- Shannon','Jensen-Shannon'), updated_at=1796745600000 WHERE id='eeb936c4-cf81-4981-8a11-14a35ff81671' AND (instr(body_text,'Jensen- Shannon')>0);
--> statement-breakpoint

-- fall-2014 GP29 /meetings/fall-2014/abstracts/4bd15fc0-b61c-471f-8acd-77fee9eec25c
-- Pairs: SKN- 1, -> SKN-1,; trx- 1</em> -> trx-1</em>
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='4bd15fc0-b61c-471f-8acd-77fee9eec25c' AND (instr(body_text,'SKN- 1,')>0 OR instr(body_text,'trx- 1</em>')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(body_text,'SKN- 1,','SKN-1,'),'trx- 1</em>','trx-1</em>'), updated_at=1796745600000 WHERE id='4bd15fc0-b61c-471f-8acd-77fee9eec25c' AND (instr(body_text,'SKN- 1,')>0 OR instr(body_text,'trx- 1</em>')>0);
--> statement-breakpoint

-- fall-2014 GP43 /meetings/fall-2014/abstracts/bea772c4-9c8e-49dd-a9c8-db46990daca5
-- Pairs: High- Throughput -> High-Throughput
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='bea772c4-9c8e-49dd-a9c8-db46990daca5' AND (instr(title,'High- Throughput')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET title=REPLACE(title,'High- Throughput','High-Throughput'), updated_at=1796745600000 WHERE id='bea772c4-9c8e-49dd-a9c8-db46990daca5' AND (instr(title,'High- Throughput')>0);
--> statement-breakpoint

-- fall-2014 PP2 /meetings/fall-2014/abstracts/127bf811-d965-4a92-8750-10a96993f1ff
-- Pairs: HrrA- HrrS -> HrrA-HrrS
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='127bf811-d965-4a92-8750-10a96993f1ff' AND (instr(body_text,'HrrA- HrrS')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'HrrA- HrrS','HrrA-HrrS'), updated_at=1796745600000 WHERE id='127bf811-d965-4a92-8750-10a96993f1ff' AND (instr(body_text,'HrrA- HrrS')>0);
--> statement-breakpoint

-- fall-2014 PP3 /meetings/fall-2014/abstracts/4b9815e7-6c35-4d86-9188-b87ced965cf3
-- Pairs: 39- KEALSDGI-46 -> 39-KEALSDGI-46
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='4b9815e7-6c35-4d86-9188-b87ced965cf3' AND (instr(body_text,'39- KEALSDGI-46')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'39- KEALSDGI-46','39-KEALSDGI-46'), updated_at=1796745600000 WHERE id='4b9815e7-6c35-4d86-9188-b87ced965cf3' AND (instr(body_text,'39- KEALSDGI-46')>0);
--> statement-breakpoint

-- fall-2014 FS2 /meetings/fall-2014/abstracts/86d4bad0-7efc-4045-bc75-73138b682e37
-- Pairs: IL- 12p40, -> IL-12p40,
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='86d4bad0-7efc-4045-bc75-73138b682e37' AND (instr(body_text,'IL- 12p40,')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'IL- 12p40,','IL-12p40,'), updated_at=1796745600000 WHERE id='86d4bad0-7efc-4045-bc75-73138b682e37' AND (instr(body_text,'IL- 12p40,')>0);
--> statement-breakpoint

-- fall-2015 GP3 /meetings/fall-2015/abstracts/f0465653-7fc0-4be1-9c67-6404948be150
-- Pairs: Antibiotic- Associated -> Antibiotic-Associated
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='f0465653-7fc0-4be1-9c67-6404948be150' AND (instr(body_text,'Antibiotic- Associated')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'Antibiotic- Associated','Antibiotic-Associated'), updated_at=1796745600000 WHERE id='f0465653-7fc0-4be1-9c67-6404948be150' AND (instr(body_text,'Antibiotic- Associated')>0);
--> statement-breakpoint

-- fall-2015 GP4 /meetings/fall-2015/abstracts/86e72edb-bfd7-44d0-b237-65c119d97ecf
-- Pairs: Allelic- Coupled -> Allelic-Coupled
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='86e72edb-bfd7-44d0-b237-65c119d97ecf' AND (instr(body_text,'Allelic- Coupled')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'Allelic- Coupled','Allelic-Coupled'), updated_at=1796745600000 WHERE id='86e72edb-bfd7-44d0-b237-65c119d97ecf' AND (instr(body_text,'Allelic- Coupled')>0);
--> statement-breakpoint

-- fall-2015 GP7 /meetings/fall-2015/abstracts/0bbab132-520a-4417-8967-9268817058ff
-- Pairs: GC- Skew, -> GC-Skew,
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='0bbab132-520a-4417-8967-9268817058ff' AND (instr(body_text,'GC- Skew,')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'GC- Skew,','GC-Skew,'), updated_at=1796745600000 WHERE id='0bbab132-520a-4417-8967-9268817058ff' AND (instr(body_text,'GC- Skew,')>0);
--> statement-breakpoint

-- fall-2015 GP13 /meetings/fall-2015/abstracts/1d81a86b-8c25-4eac-8fb5-410cc3c2a41d
-- Pairs: GM- CSF. -> GM-CSF.
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='1d81a86b-8c25-4eac-8fb5-410cc3c2a41d' AND (instr(body_text,'GM- CSF.')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'GM- CSF.','GM-CSF.'), updated_at=1796745600000 WHERE id='1d81a86b-8c25-4eac-8fb5-410cc3c2a41d' AND (instr(body_text,'GM- CSF.')>0);
--> statement-breakpoint

-- fall-2015 FPP6 /meetings/fall-2015/abstracts/a13c0666-c0f1-4fae-9e3f-c4160b386595
-- Pairs: di- GMP -> di-GMP
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='a13c0666-c0f1-4fae-9e3f-c4160b386595' AND (instr(body_text,'di- GMP')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'di- GMP','di-GMP'), updated_at=1796745600000 WHERE id='a13c0666-c0f1-4fae-9e3f-c4160b386595' AND (instr(body_text,'di- GMP')>0);
--> statement-breakpoint

-- fall-2018 (no code) /meetings/fall-2018/abstracts/25b2fcec-1b95-4697-b32d-368884a39547
-- Pairs: Tp53- induced -> Tp53-induced
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='25b2fcec-1b95-4697-b32d-368884a39547' AND (instr(body_text,'Tp53- induced')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'Tp53- induced','Tp53-induced'), updated_at=1796745600000 WHERE id='25b2fcec-1b95-4697-b32d-368884a39547' AND (instr(body_text,'Tp53- induced')>0);
--> statement-breakpoint

-- fall-2018 GP4 /meetings/fall-2018/abstracts/79ed23a5-ace6-4a61-816a-e89d8b8b66bd
-- Pairs: RT- PCR) -> RT-PCR)
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='79ed23a5-ace6-4a61-816a-e89d8b8b66bd' AND (instr(body_text,'RT- PCR)')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'RT- PCR)','RT-PCR)'), updated_at=1796745600000 WHERE id='79ed23a5-ace6-4a61-816a-e89d8b8b66bd' AND (instr(body_text,'RT- PCR)')>0);
--> statement-breakpoint

-- fall-2018 UP3 /meetings/fall-2018/abstracts/75e90e88-7975-43b6-8761-1b9777c011ba
-- Pairs: Post- Hurricane -> Post-Hurricane
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='75e90e88-7975-43b6-8761-1b9777c011ba' AND (instr(title,'Post- Hurricane')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET title=REPLACE(title,'Post- Hurricane','Post-Hurricane'), updated_at=1796745600000 WHERE id='75e90e88-7975-43b6-8761-1b9777c011ba' AND (instr(title,'Post- Hurricane')>0);
--> statement-breakpoint

-- fall-2018 UP22 /meetings/fall-2018/abstracts/b0b820d3-40c9-4907-afe1-bc05df9fc2a7
-- Pairs: CRISPR- Cas9 -> CRISPR-Cas9
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='b0b820d3-40c9-4907-afe1-bc05df9fc2a7' AND (instr(body_text,'CRISPR- Cas9')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'CRISPR- Cas9','CRISPR-Cas9'), updated_at=1796745600000 WHERE id='b0b820d3-40c9-4907-afe1-bc05df9fc2a7' AND (instr(body_text,'CRISPR- Cas9')>0);
--> statement-breakpoint

-- fall-2018 (no code) /meetings/fall-2018/abstracts/7c70ce2e-de4c-4b0f-a000-411a76f20169
-- Pairs: C1- T3 -> C1-T3
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='7c70ce2e-de4c-4b0f-a000-411a76f20169' AND (instr(body_text,'C1- T3')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'C1- T3','C1-T3'), updated_at=1796745600000 WHERE id='7c70ce2e-de4c-4b0f-a000-411a76f20169' AND (instr(body_text,'C1- T3')>0);
--> statement-breakpoint

-- fall-2018 (no code) /meetings/fall-2018/abstracts/b9865cc6-6f66-4915-b1d9-79e07ebe8790
-- Pairs: SEA- PHAGES). -> SEA-PHAGES).; SEA- PHAGE. -> SEA-PHAGE.
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='b9865cc6-6f66-4915-b1d9-79e07ebe8790' AND (instr(body_text,'SEA- PHAGES).')>0 OR instr(body_text,'SEA- PHAGE.')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(body_text,'SEA- PHAGES).','SEA-PHAGES).'),'SEA- PHAGE.','SEA-PHAGE.'), updated_at=1796745600000 WHERE id='b9865cc6-6f66-4915-b1d9-79e07ebe8790' AND (instr(body_text,'SEA- PHAGES).')>0 OR instr(body_text,'SEA- PHAGE.')>0);
--> statement-breakpoint

-- fall-2021 FP1 /meetings/fall-2021/abstracts/65c6b51a-e6a9-4f36-9a09-bb27b1dccec1
-- Pairs: β- lactamases. -> β-lactamases.
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='65c6b51a-e6a9-4f36-9a09-bb27b1dccec1' AND (instr(body_text,'β- lactamases.')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'β- lactamases.','β-lactamases.'), updated_at=1796745600000 WHERE id='65c6b51a-e6a9-4f36-9a09-bb27b1dccec1' AND (instr(body_text,'β- lactamases.')>0);
--> statement-breakpoint

-- fall-2022 CT 30 /meetings/fall-2022/abstracts/5f8673e1-c18c-42f8-9762-2d35c722d296
-- Pairs: toxin- producing -> toxin-producing
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='5f8673e1-c18c-42f8-9762-2d35c722d296' AND (instr(title,'toxin- producing')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET title=REPLACE(title,'toxin- producing','toxin-producing'), updated_at=1796745600000 WHERE id='5f8673e1-c18c-42f8-9762-2d35c722d296' AND (instr(title,'toxin- producing')>0);
--> statement-breakpoint

-- fall-2024 UGM 1 /meetings/fall-2024/abstracts/d8752d96-1acc-41b6-80f8-0f8b16d3ae46
-- Pairs: PhotoPhage- mediated -> PhotoPhage-mediated
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='d8752d96-1acc-41b6-80f8-0f8b16d3ae46' AND (instr(body_text,'PhotoPhage- mediated')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'PhotoPhage- mediated','PhotoPhage-mediated'), updated_at=1796745600000 WHERE id='d8752d96-1acc-41b6-80f8-0f8b16d3ae46' AND (instr(body_text,'PhotoPhage- mediated')>0);
--> statement-breakpoint

-- fall-2024 UGM 2 /meetings/fall-2024/abstracts/3f418b8f-f5c9-4cdd-8cce-43695a206e62
-- Pairs: high- risk -> high-risk
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='3f418b8f-f5c9-4cdd-8cce-43695a206e62' AND (instr(body_text,'high- risk')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'high- risk','high-risk'), updated_at=1796745600000 WHERE id='3f418b8f-f5c9-4cdd-8cce-43695a206e62' AND (instr(body_text,'high- risk')>0);
--> statement-breakpoint

-- fall-2024 GSMM 2 /meetings/fall-2024/abstracts/04913cff-7650-44a6-b054-dcfeb8887442
-- Pairs: R5- resistant -> R5-resistant
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='04913cff-7650-44a6-b054-dcfeb8887442' AND (instr(body_text,'R5- resistant')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'R5- resistant','R5-resistant'), updated_at=1796745600000 WHERE id='04913cff-7650-44a6-b054-dcfeb8887442' AND (instr(body_text,'R5- resistant')>0);
--> statement-breakpoint

-- fall-2024 GSMM 8 /meetings/fall-2024/abstracts/261cc90f-c7ef-43b6-9216-e88a0f20cab0
-- Pairs: EG- lacking -> EG-lacking; feeding- mediated -> feeding-mediated
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='261cc90f-c7ef-43b6-9216-e88a0f20cab0' AND (instr(body_text,'EG- lacking')>0 OR instr(body_text,'feeding- mediated')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(body_text,'EG- lacking','EG-lacking'),'feeding- mediated','feeding-mediated'), updated_at=1796745600000 WHERE id='261cc90f-c7ef-43b6-9216-e88a0f20cab0' AND (instr(body_text,'EG- lacking')>0 OR instr(body_text,'feeding- mediated')>0);
--> statement-breakpoint

-- fall-2024 GSMM 9 /meetings/fall-2024/abstracts/22d09e4c-5977-432c-a38f-f37bf77e7053
-- Pairs: Laboratory- reared -> Laboratory-reared
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='22d09e4c-5977-432c-a38f-f37bf77e7053' AND (instr(body_text,'Laboratory- reared')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'Laboratory- reared','Laboratory-reared'), updated_at=1796745600000 WHERE id='22d09e4c-5977-432c-a38f-f37bf77e7053' AND (instr(body_text,'Laboratory- reared')>0);
--> statement-breakpoint

-- fall-2024 GSGM 5 /meetings/fall-2024/abstracts/5d36c63e-5df7-40f0-952a-75d758bac889
-- Pairs: pre- tRNAs -> pre-tRNAs
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='5d36c63e-5df7-40f0-952a-75d758bac889' AND (instr(body_text,'pre- tRNAs')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'pre- tRNAs','pre-tRNAs'), updated_at=1796745600000 WHERE id='5d36c63e-5df7-40f0-952a-75d758bac889' AND (instr(body_text,'pre- tRNAs')>0);
--> statement-breakpoint

-- fall-2024 GSGM 6 /meetings/fall-2024/abstracts/809c6305-50b6-44a6-ba63-88a9ac336f49
-- Pairs: temperature- dependent -> temperature-dependent
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='809c6305-50b6-44a6-ba63-88a9ac336f49' AND (instr(body_text,'temperature- dependent')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'temperature- dependent','temperature-dependent'), updated_at=1796745600000 WHERE id='809c6305-50b6-44a6-ba63-88a9ac336f49' AND (instr(body_text,'temperature- dependent')>0);
--> statement-breakpoint

-- fall-2024 GSGM 7 /meetings/fall-2024/abstracts/5a8a1b6b-05ab-4455-9b83-91ee3de665e1
-- Pairs: source- specific -> source-specific
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='5a8a1b6b-05ab-4455-9b83-91ee3de665e1' AND (instr(body_text,'source- specific')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'source- specific','source-specific'), updated_at=1796745600000 WHERE id='5a8a1b6b-05ab-4455-9b83-91ee3de665e1' AND (instr(body_text,'source- specific')>0);
--> statement-breakpoint

-- fall-2024 GSGM 8 /meetings/fall-2024/abstracts/671de7b4-6df3-4878-83c3-86516c29e631
-- Pairs: wild- type. -> wild-type.
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='671de7b4-6df3-4878-83c3-86516c29e631' AND (instr(body_text,'wild- type.')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'wild- type.','wild-type.'), updated_at=1796745600000 WHERE id='671de7b4-6df3-4878-83c3-86516c29e631' AND (instr(body_text,'wild- type.')>0);
--> statement-breakpoint

-- fall-2024 GSGM 11 /meetings/fall-2024/abstracts/a445de7b-8efa-4afd-8388-e2b54c4c3f55
-- Pairs: LPS- deficient -> LPS-deficient
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='a445de7b-8efa-4afd-8388-e2b54c4c3f55' AND (instr(body_text,'LPS- deficient')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'LPS- deficient','LPS-deficient'), updated_at=1796745600000 WHERE id='a445de7b-8efa-4afd-8388-e2b54c4c3f55' AND (instr(body_text,'LPS- deficient')>0);
--> statement-breakpoint

-- fall-2024 VP-3T /meetings/fall-2024/abstracts/7c596c4b-2ad5-4ff6-95ae-c864e5809200
-- Pairs: bucket- derived -> bucket-derived
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='7c596c4b-2ad5-4ff6-95ae-c864e5809200' AND (instr(body_text,'bucket- derived')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'bucket- derived','bucket-derived'), updated_at=1796745600000 WHERE id='7c596c4b-2ad5-4ff6-95ae-c864e5809200' AND (instr(body_text,'bucket- derived')>0);
--> statement-breakpoint

-- fall-2024 ARM-4T /meetings/fall-2024/abstracts/a078119d-f80b-4e97-9160-2e71a1ec20e7
-- Pairs: β- lactamase-producing -> β-lactamase-producing; stably- resistant -> stably-resistant
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='a078119d-f80b-4e97-9160-2e71a1ec20e7' AND (instr(body_text,'β- lactamase-producing')>0 OR instr(body_text,'stably- resistant')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(body_text,'β- lactamase-producing','β-lactamase-producing'),'stably- resistant','stably-resistant'), updated_at=1796745600000 WHERE id='a078119d-f80b-4e97-9160-2e71a1ec20e7' AND (instr(body_text,'β- lactamase-producing')>0 OR instr(body_text,'stably- resistant')>0);
--> statement-breakpoint

-- fall-2024 EM-5F /meetings/fall-2024/abstracts/87b0f51c-8045-44d7-a9fd-1fb488f8e9ec
-- Pairs: sub- lethal -> sub-lethal; short- lasting -> short-lasting
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='87b0f51c-8045-44d7-a9fd-1fb488f8e9ec' AND (instr(body_text,'sub- lethal')>0 OR instr(body_text,'short- lasting')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(body_text,'sub- lethal','sub-lethal'),'short- lasting','short-lasting'), updated_at=1796745600000 WHERE id='87b0f51c-8045-44d7-a9fd-1fb488f8e9ec' AND (instr(body_text,'sub- lethal')>0 OR instr(body_text,'short- lasting')>0);
--> statement-breakpoint

-- fall-2024 FI-3F /meetings/fall-2024/abstracts/c996ca61-9f85-408e-93a3-0bd55b2cab20
-- Pairs: multidrug- resistant -> multidrug-resistant
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='c996ca61-9f85-408e-93a3-0bd55b2cab20' AND (instr(body_text,'multidrug- resistant')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'multidrug- resistant','multidrug-resistant'), updated_at=1796745600000 WHERE id='c996ca61-9f85-408e-93a3-0bd55b2cab20' AND (instr(body_text,'multidrug- resistant')>0);
--> statement-breakpoint

-- fall-2024 VBP-2F /meetings/fall-2024/abstracts/56ee688f-7f32-41c8-b100-93e6d5663bb6
-- Pairs: motif- containing -> motif-containing
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='56ee688f-7f32-41c8-b100-93e6d5663bb6' AND (instr(body_text,'motif- containing')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'motif- containing','motif-containing'), updated_at=1796745600000 WHERE id='56ee688f-7f32-41c8-b100-93e6d5663bb6' AND (instr(body_text,'motif- containing')>0);
--> statement-breakpoint

-- fall-2024 VBP-3T /meetings/fall-2024/abstracts/5169c04e-43ec-4090-8f2a-4992e421a5b0
-- Pairs: cell- derived -> cell-derived
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='5169c04e-43ec-4090-8f2a-4992e421a5b0' AND (instr(body_text,'cell- derived')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'cell- derived','cell-derived'), updated_at=1796745600000 WHERE id='5169c04e-43ec-4090-8f2a-4992e421a5b0' AND (instr(body_text,'cell- derived')>0);
--> statement-breakpoint

-- fall-2024 UGP 3 /meetings/fall-2024/abstracts/5f051fce-341c-4edd-8c95-dd8ddd2aa3b2
-- Pairs: Alliance- Phage -> Alliance-Phage
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='5f051fce-341c-4edd-8c95-dd8ddd2aa3b2' AND (instr(body_text,'Alliance- Phage')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'Alliance- Phage','Alliance-Phage'), updated_at=1796745600000 WHERE id='5f051fce-341c-4edd-8c95-dd8ddd2aa3b2' AND (instr(body_text,'Alliance- Phage')>0);
--> statement-breakpoint

-- fall-2024 UGP 15 /meetings/fall-2024/abstracts/82ae5b76-b020-40eb-b1d5-3220bd84a97d
-- Pairs: fluorescently- labeled -> fluorescently-labeled
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='82ae5b76-b020-40eb-b1d5-3220bd84a97d' AND (instr(body_text,'fluorescently- labeled')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'fluorescently- labeled','fluorescently-labeled'), updated_at=1796745600000 WHERE id='82ae5b76-b020-40eb-b1d5-3220bd84a97d' AND (instr(body_text,'fluorescently- labeled')>0);
--> statement-breakpoint

-- fall-2024 UGP 21 /meetings/fall-2024/abstracts/5ce3dc64-f40b-47bb-8348-b1f823980be9
-- Pairs: Calu- 3), -> Calu-3),; sub- lytic -> sub-lytic
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='5ce3dc64-f40b-47bb-8348-b1f823980be9' AND (instr(body_text,'Calu- 3),')>0 OR instr(body_text,'sub- lytic')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(body_text,'Calu- 3),','Calu-3),'),'sub- lytic','sub-lytic'), updated_at=1796745600000 WHERE id='5ce3dc64-f40b-47bb-8348-b1f823980be9' AND (instr(body_text,'Calu- 3),')>0 OR instr(body_text,'sub- lytic')>0);
--> statement-breakpoint

-- fall-2024 UGP 23 /meetings/fall-2024/abstracts/0cd5f28b-bdaa-4935-97b3-0b2183d2f034
-- Pairs: gain- of-function -> gain-of-function
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='0cd5f28b-bdaa-4935-97b3-0b2183d2f034' AND (instr(body_text,'gain- of-function')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'gain- of-function','gain-of-function'), updated_at=1796745600000 WHERE id='0cd5f28b-bdaa-4935-97b3-0b2183d2f034' AND (instr(body_text,'gain- of-function')>0);
--> statement-breakpoint

-- fall-2024 GSP 10 /meetings/fall-2024/abstracts/c2f880dd-72c2-43fb-a201-dd690e74736f
-- Pairs: antimicrobial- resistant -> antimicrobial-resistant
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='c2f880dd-72c2-43fb-a201-dd690e74736f' AND (instr(body_text,'antimicrobial- resistant')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'antimicrobial- resistant','antimicrobial-resistant'), updated_at=1796745600000 WHERE id='c2f880dd-72c2-43fb-a201-dd690e74736f' AND (instr(body_text,'antimicrobial- resistant')>0);
--> statement-breakpoint

-- fall-2024 GSP 18 /meetings/fall-2024/abstracts/6b46590d-ea85-4af4-b6d5-2b3e17988ed6
-- Pairs: transcription- targeted -> transcription-targeted
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='6b46590d-ea85-4af4-b6d5-2b3e17988ed6' AND (instr(body_text,'transcription- targeted')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'transcription- targeted','transcription-targeted'), updated_at=1796745600000 WHERE id='6b46590d-ea85-4af4-b6d5-2b3e17988ed6' AND (instr(body_text,'transcription- targeted')>0);
--> statement-breakpoint

-- fall-2024 GSP 19 /meetings/fall-2024/abstracts/b1178a78-0e9b-44f3-8b5d-0852666bb2de
-- Pairs: strain- specific -> strain-specific; STEC- pathogroups -> STEC-pathogroups
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='b1178a78-0e9b-44f3-8b5d-0852666bb2de' AND (instr(body_text,'strain- specific')>0 OR instr(body_text,'STEC- pathogroups')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(body_text,'strain- specific','strain-specific'),'STEC- pathogroups','STEC-pathogroups'), updated_at=1796745600000 WHERE id='b1178a78-0e9b-44f3-8b5d-0852666bb2de' AND (instr(body_text,'strain- specific')>0 OR instr(body_text,'STEC- pathogroups')>0);
--> statement-breakpoint

-- fall-2024 GSP 20 /meetings/fall-2024/abstracts/4d5e8eb2-c426-4c1c-bc14-8a03854fe564
-- Pairs: b- oxidation. -> b-oxidation.
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='4d5e8eb2-c426-4c1c-bc14-8a03854fe564' AND (instr(body_text,'b- oxidation.')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'b- oxidation.','b-oxidation.'), updated_at=1796745600000 WHERE id='4d5e8eb2-c426-4c1c-bc14-8a03854fe564' AND (instr(body_text,'b- oxidation.')>0);
--> statement-breakpoint

-- fall-2024 GSP 26 /meetings/fall-2024/abstracts/0f7253a1-2664-417a-abfc-2c0e4caebd70
-- Pairs: sub- inhibitory -> sub-inhibitory
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='0f7253a1-2664-417a-abfc-2c0e4caebd70' AND (instr(body_text,'sub- inhibitory')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'sub- inhibitory','sub-inhibitory'), updated_at=1796745600000 WHERE id='0f7253a1-2664-417a-abfc-2c0e4caebd70' AND (instr(body_text,'sub- inhibitory')>0);
--> statement-breakpoint

-- fall-2024 GSP 27 /meetings/fall-2024/abstracts/93eb7a32-2048-443c-beb0-24f34b0c13ec
-- Pairs: 83972- containing -> 83972-containing
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='93eb7a32-2048-443c-beb0-24f34b0c13ec' AND (instr(body_text,'83972- containing')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'83972- containing','83972-containing'), updated_at=1796745600000 WHERE id='93eb7a32-2048-443c-beb0-24f34b0c13ec' AND (instr(body_text,'83972- containing')>0);
--> statement-breakpoint

-- fall-2024 GSP 28 /meetings/fall-2024/abstracts/8b5cb1bc-4fac-4642-966b-84d76067cd6b
-- Pairs: UAMS- 1 -> UAMS-1
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='8b5cb1bc-4fac-4642-966b-84d76067cd6b' AND (instr(body_text,'UAMS- 1')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'UAMS- 1','UAMS-1'), updated_at=1796745600000 WHERE id='8b5cb1bc-4fac-4642-966b-84d76067cd6b' AND (instr(body_text,'UAMS- 1')>0);
--> statement-breakpoint

-- fall-2024 GSP 34 /meetings/fall-2024/abstracts/8c2a5977-6637-4677-bb26-ef3d8cb0a4a7
-- Pairs: infection- relevant -> infection-relevant
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='8c2a5977-6637-4677-bb26-ef3d8cb0a4a7' AND (instr(body_text,'infection- relevant')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'infection- relevant','infection-relevant'), updated_at=1796745600000 WHERE id='8c2a5977-6637-4677-bb26-ef3d8cb0a4a7' AND (instr(body_text,'infection- relevant')>0);
--> statement-breakpoint

-- fall-2024 GSP 40 /meetings/fall-2024/abstracts/00eda831-ce0e-4e7f-8be8-b4527537820a
-- Pairs: 13- acetate -> 13-acetate
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='00eda831-ce0e-4e7f-8be8-b4527537820a' AND (instr(body_text,'13- acetate')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'13- acetate','13-acetate'), updated_at=1796745600000 WHERE id='00eda831-ce0e-4e7f-8be8-b4527537820a' AND (instr(body_text,'13- acetate')>0);
--> statement-breakpoint

-- fall-2024 GSP 41 /meetings/fall-2024/abstracts/0d76ccea-ac86-4552-9d95-93d97cf2c815
-- Pairs: single- cell -> single-cell
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='0d76ccea-ac86-4552-9d95-93d97cf2c815' AND (instr(body_text,'single- cell')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'single- cell','single-cell'), updated_at=1796745600000 WHERE id='0d76ccea-ac86-4552-9d95-93d97cf2c815' AND (instr(body_text,'single- cell')>0);
--> statement-breakpoint

-- fall-2024 GSP 44 /meetings/fall-2024/abstracts/aaad5033-b037-4e6f-ac3d-5ebedee9c1a0
-- Pairs: live- attenuated -> live-attenuated; Ad5- YFV -> Ad5-YFV
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='aaad5033-b037-4e6f-ac3d-5ebedee9c1a0' AND (instr(body_text,'live- attenuated')>0 OR instr(body_text,'Ad5- YFV')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(body_text,'live- attenuated','live-attenuated'),'Ad5- YFV','Ad5-YFV'), updated_at=1796745600000 WHERE id='aaad5033-b037-4e6f-ac3d-5ebedee9c1a0' AND (instr(body_text,'live- attenuated')>0 OR instr(body_text,'Ad5- YFV')>0);
--> statement-breakpoint

-- fall-2024 GSP 45 /meetings/fall-2024/abstracts/897015d6-96f5-46da-95a2-2af8f99f9286
-- Pairs: species- specific, -> species-specific,
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='897015d6-96f5-46da-95a2-2af8f99f9286' AND (instr(body_text,'species- specific,')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'species- specific,','species-specific,'), updated_at=1796745600000 WHERE id='897015d6-96f5-46da-95a2-2af8f99f9286' AND (instr(body_text,'species- specific,')>0);
--> statement-breakpoint

-- fall-2024 GSP 48 /meetings/fall-2024/abstracts/3d67d6d7-3742-40a8-beae-a04bc7397b64
-- Pairs: scRNA- seq, -> scRNA-seq,
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='3d67d6d7-3742-40a8-beae-a04bc7397b64' AND (instr(body_text,'scRNA- seq,')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'scRNA- seq,','scRNA-seq,'), updated_at=1796745600000 WHERE id='3d67d6d7-3742-40a8-beae-a04bc7397b64' AND (instr(body_text,'scRNA- seq,')>0);
--> statement-breakpoint

-- spring-2015 U25 /meetings/spring-2015/abstracts/658c5a20-da2c-4ad8-b717-e3b47e19bc9e
-- Pairs: IC- 138 -> IC-138
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='658c5a20-da2c-4ad8-b717-e3b47e19bc9e' AND (instr(body_text,'IC- 138')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'IC- 138','IC-138'), updated_at=1796745600000 WHERE id='658c5a20-da2c-4ad8-b717-e3b47e19bc9e' AND (instr(body_text,'IC- 138')>0);
--> statement-breakpoint

-- spring-2015 U29 /meetings/spring-2015/abstracts/f3c3eae4-a8a3-4c1e-8348-5f98c2768563
-- Pairs: Two- Hybrid -> Two-Hybrid
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='f3c3eae4-a8a3-4c1e-8348-5f98c2768563' AND (instr(title,'Two- Hybrid')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET title=REPLACE(title,'Two- Hybrid','Two-Hybrid'), updated_at=1796745600000 WHERE id='f3c3eae4-a8a3-4c1e-8348-5f98c2768563' AND (instr(title,'Two- Hybrid')>0);
--> statement-breakpoint

-- spring-2015 F1 /meetings/spring-2015/abstracts/494ffad1-2852-4f13-915f-33b875e0e028
-- Pairs: di- GMP -> di-GMP
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='494ffad1-2852-4f13-915f-33b875e0e028' AND (instr(body_text,'di- GMP')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'di- GMP','di-GMP'), updated_at=1796745600000 WHERE id='494ffad1-2852-4f13-915f-33b875e0e028' AND (instr(body_text,'di- GMP')>0);
--> statement-breakpoint

-- spring-2017 (no code) /meetings/spring-2017/abstracts/4db4bae3-77fa-43ef-ac01-f5eab7b71c75
-- Pairs: November- December -> November-December
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='4db4bae3-77fa-43ef-ac01-f5eab7b71c75' AND (instr(body_text,'November- December')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'November- December','November-December'), updated_at=1796745600000 WHERE id='4db4bae3-77fa-43ef-ac01-f5eab7b71c75' AND (instr(body_text,'November- December')>0);
--> statement-breakpoint

-- spring-2017 G12 /meetings/spring-2017/abstracts/fcaabf6f-cc1d-47fa-a344-2396fe3521b9
-- Pairs: LytR- CpsA-Psr -> LytR-CpsA-Psr; Two- Hybrid -> Two-Hybrid
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='fcaabf6f-cc1d-47fa-a344-2396fe3521b9' AND (instr(body_text,'LytR- CpsA-Psr')>0 OR instr(body_text,'Two- Hybrid')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(body_text,'LytR- CpsA-Psr','LytR-CpsA-Psr'),'Two- Hybrid','Two-Hybrid'), updated_at=1796745600000 WHERE id='fcaabf6f-cc1d-47fa-a344-2396fe3521b9' AND (instr(body_text,'LytR- CpsA-Psr')>0 OR instr(body_text,'Two- Hybrid')>0);
--> statement-breakpoint

-- spring-2018 UGP21 /meetings/spring-2018/abstracts/41efaae6-c735-439b-82fb-d53d01766146
-- Pairs: A- Motility), -> A-Motility),
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='41efaae6-c735-439b-82fb-d53d01766146' AND (instr(body_text,'A- Motility),')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'A- Motility),','A-Motility),'), updated_at=1796745600000 WHERE id='41efaae6-c735-439b-82fb-d53d01766146' AND (instr(body_text,'A- Motility),')>0);
--> statement-breakpoint

-- spring-2018 UGP37 /meetings/spring-2018/abstracts/47e656ea-f642-4ed4-a029-6c6376d961bf
-- Pairs: SEA- PHAGES -> SEA-PHAGES
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='47e656ea-f642-4ed4-a029-6c6376d961bf' AND (instr(body_text,'SEA- PHAGES')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'SEA- PHAGES','SEA-PHAGES'), updated_at=1796745600000 WHERE id='47e656ea-f642-4ed4-a029-6c6376d961bf' AND (instr(body_text,'SEA- PHAGES')>0);
--> statement-breakpoint

-- spring-2018 UGP39 /meetings/spring-2018/abstracts/17a6d8c8-4b5b-49a6-a3ae-26a49bff647d
-- Pairs: SEA- PHAGE -> SEA-PHAGE
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='17a6d8c8-4b5b-49a6-a3ae-26a49bff647d' AND (instr(body_text,'SEA- PHAGE')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'SEA- PHAGE','SEA-PHAGE'), updated_at=1796745600000 WHERE id='17a6d8c8-4b5b-49a6-a3ae-26a49bff647d' AND (instr(body_text,'SEA- PHAGE')>0);
--> statement-breakpoint

-- spring-2018 UGP41 /meetings/spring-2018/abstracts/b77044b7-68bb-426c-9056-8dc4db84a3a2
-- Pairs: SEA- PHAGES -> SEA-PHAGES
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='b77044b7-68bb-426c-9056-8dc4db84a3a2' AND (instr(body_text,'SEA- PHAGES')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'SEA- PHAGES','SEA-PHAGES'), updated_at=1796745600000 WHERE id='b77044b7-68bb-426c-9056-8dc4db84a3a2' AND (instr(body_text,'SEA- PHAGES')>0);
--> statement-breakpoint

-- spring-2018 UGP44 /meetings/spring-2018/abstracts/c6cc28c5-3777-478d-a970-bf2432b9f2b7
-- Pairs: SEA- PHAGES -> SEA-PHAGES
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='c6cc28c5-3777-478d-a970-bf2432b9f2b7' AND (instr(body_text,'SEA- PHAGES')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'SEA- PHAGES','SEA-PHAGES'), updated_at=1796745600000 WHERE id='c6cc28c5-3777-478d-a970-bf2432b9f2b7' AND (instr(body_text,'SEA- PHAGES')>0);
--> statement-breakpoint

-- spring-2018 UGP50 /meetings/spring-2018/abstracts/3e8befe0-ca8a-4e47-a345-717969af39aa
-- Pairs: SDS- PAGE -> SDS-PAGE
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='3e8befe0-ca8a-4e47-a345-717969af39aa' AND (instr(body_text,'SDS- PAGE')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'SDS- PAGE','SDS-PAGE'), updated_at=1796745600000 WHERE id='3e8befe0-ca8a-4e47-a345-717969af39aa' AND (instr(body_text,'SDS- PAGE')>0);
--> statement-breakpoint

-- spring-2018 GP6 /meetings/spring-2018/abstracts/52ccf41c-6e2f-4ea0-bc7d-bffa11f6c72a
-- Pairs: SDS- PAGE -> SDS-PAGE
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='52ccf41c-6e2f-4ea0-bc7d-bffa11f6c72a' AND (instr(body_text,'SDS- PAGE')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'SDS- PAGE','SDS-PAGE'), updated_at=1796745600000 WHERE id='52ccf41c-6e2f-4ea0-bc7d-bffa11f6c72a' AND (instr(body_text,'SDS- PAGE')>0);
--> statement-breakpoint

-- spring-2019 U41 /meetings/spring-2019/abstracts/ccd37d4a-2498-4266-9f63-aec4baf6dc61
-- Pairs: SEA- PHAGES -> SEA-PHAGES
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='ccd37d4a-2498-4266-9f63-aec4baf6dc61' AND (instr(body_text,'SEA- PHAGES')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'SEA- PHAGES','SEA-PHAGES'), updated_at=1796745600000 WHERE id='ccd37d4a-2498-4266-9f63-aec4baf6dc61' AND (instr(body_text,'SEA- PHAGES')>0);
--> statement-breakpoint

-- spring-2019 U47 /meetings/spring-2019/abstracts/e3f35ed6-c352-4bb6-8e6f-55304a90c80b
-- Pairs: SEA- PHAGES -> SEA-PHAGES
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='e3f35ed6-c352-4bb6-8e6f-55304a90c80b' AND (instr(body_text,'SEA- PHAGES')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'SEA- PHAGES','SEA-PHAGES'), updated_at=1796745600000 WHERE id='e3f35ed6-c352-4bb6-8e6f-55304a90c80b' AND (instr(body_text,'SEA- PHAGES')>0);
--> statement-breakpoint

-- spring-2019 U54 /meetings/spring-2019/abstracts/74df500b-7ba8-4001-9169-75400e86bbad
-- Pairs: Soil- Dwelling -> Soil-Dwelling
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='74df500b-7ba8-4001-9169-75400e86bbad' AND (instr(title,'Soil- Dwelling')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET title=REPLACE(title,'Soil- Dwelling','Soil-Dwelling'), updated_at=1796745600000 WHERE id='74df500b-7ba8-4001-9169-75400e86bbad' AND (instr(title,'Soil- Dwelling')>0);
--> statement-breakpoint

-- spring-2019 G5 /meetings/spring-2019/abstracts/41c4aac1-e7ba-47bb-9d2c-f27199146e0c
-- Pairs: MIP- 1α, -> MIP-1α,
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='41c4aac1-e7ba-47bb-9d2c-f27199146e0c' AND (instr(body_text,'MIP- 1α,')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'MIP- 1α,','MIP-1α,'), updated_at=1796745600000 WHERE id='41c4aac1-e7ba-47bb-9d2c-f27199146e0c' AND (instr(body_text,'MIP- 1α,')>0);
--> statement-breakpoint

-- spring-2019 G6 /meetings/spring-2019/abstracts/f3e98e4b-6905-4dfe-8d9d-c2683dfc6571
-- Pairs: EPA- 820-R-15-099. -> EPA-820-R-15-099.
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='f3e98e4b-6905-4dfe-8d9d-c2683dfc6571' AND (instr(body_text,'EPA- 820-R-15-099.')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'EPA- 820-R-15-099.','EPA-820-R-15-099.'), updated_at=1796745600000 WHERE id='f3e98e4b-6905-4dfe-8d9d-c2683dfc6571' AND (instr(body_text,'EPA- 820-R-15-099.')>0);
--> statement-breakpoint

-- spring-2019 G9 /meetings/spring-2019/abstracts/405ae571-6927-42df-9609-e9161e624072
-- Pairs: Community- Acquired -> Community-Acquired
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='405ae571-6927-42df-9609-e9161e624072' AND (instr(body_text,'Community- Acquired')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'Community- Acquired','Community-Acquired'), updated_at=1796745600000 WHERE id='405ae571-6927-42df-9609-e9161e624072' AND (instr(body_text,'Community- Acquired')>0);
--> statement-breakpoint

-- spring-2019 G14 /meetings/spring-2019/abstracts/8fefa6d0-43d5-4e6e-9804-98952ecb540a
-- Pairs: HSV- BP2 -> HSV-BP2; pTK- HSV-BP2 -> pTK-HSV-BP2
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='8fefa6d0-43d5-4e6e-9804-98952ecb540a' AND (instr(body_text,'HSV- BP2')>0 OR instr(body_text,'pTK- HSV-BP2')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(body_text,'HSV- BP2','HSV-BP2'),'pTK- HSV-BP2','pTK-HSV-BP2'), updated_at=1796745600000 WHERE id='8fefa6d0-43d5-4e6e-9804-98952ecb540a' AND (instr(body_text,'HSV- BP2')>0 OR instr(body_text,'pTK- HSV-BP2')>0);
--> statement-breakpoint

-- spring-2019 G15 /meetings/spring-2019/abstracts/8a636605-53ac-462b-956e-496531ebf770
-- Pairs: 15- 099. -> 15-099.
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='8a636605-53ac-462b-956e-496531ebf770' AND (instr(body_text,'15- 099.')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'15- 099.','15-099.'), updated_at=1796745600000 WHERE id='8a636605-53ac-462b-956e-496531ebf770' AND (instr(body_text,'15- 099.')>0);
--> statement-breakpoint

-- spring-2021 U7 /meetings/spring-2021/abstracts/5286b1fa-41d9-4ae4-bc14-29ce7ae420df
-- Pairs: NRRL- 24224. -> NRRL-24224.
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='5286b1fa-41d9-4ae4-bc14-29ce7ae420df' AND (instr(body_text,'NRRL- 24224.')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'NRRL- 24224.','NRRL-24224.'), updated_at=1796745600000 WHERE id='5286b1fa-41d9-4ae4-bc14-29ce7ae420df' AND (instr(body_text,'NRRL- 24224.')>0);
--> statement-breakpoint

-- spring-2021 G11 /meetings/spring-2021/abstracts/cc62a414-6d46-4616-98fb-2ca2c0e0609b
-- Pairs: 3- (4-hydroxyphenyl)lactate. -> 3-(4-hydroxyphenyl)lactate.
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='cc62a414-6d46-4616-98fb-2ca2c0e0609b' AND (instr(body_text,'3- (4-hydroxyphenyl)lactate.')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'3- (4-hydroxyphenyl)lactate.','3-(4-hydroxyphenyl)lactate.'), updated_at=1796745600000 WHERE id='cc62a414-6d46-4616-98fb-2ca2c0e0609b' AND (instr(body_text,'3- (4-hydroxyphenyl)lactate.')>0);
--> statement-breakpoint

-- spring-2023 UO 6 /meetings/spring-2023/abstracts/481419b4-4ff8-4019-b120-37ea339fabed
-- Pairs: β- lactam -> β-lactam
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='481419b4-4ff8-4019-b120-37ea339fabed' AND (instr(body_text,'β- lactam')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'β- lactam','β-lactam'), updated_at=1796745600000 WHERE id='481419b4-4ff8-4019-b120-37ea339fabed' AND (instr(body_text,'β- lactam')>0);
--> statement-breakpoint

-- spring-2026 UO3 /meetings/spring-2026/abstracts/7a05c370-f68c-4ced-9837-0821f42c4c60
-- Pairs: IBD- derived -> IBD-derived
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='7a05c370-f68c-4ced-9837-0821f42c4c60' AND (instr(body_text,'IBD- derived')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'IBD- derived','IBD-derived'), updated_at=1796745600000 WHERE id='7a05c370-f68c-4ced-9837-0821f42c4c60' AND (instr(body_text,'IBD- derived')>0);
--> statement-breakpoint

-- spring-2026 UO5 /meetings/spring-2026/abstracts/6058ef24-9c5e-47eb-8341-66390929b9a3
-- Pairs: BM12- R4 -> BM12-R4
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='6058ef24-9c5e-47eb-8341-66390929b9a3' AND (instr(body_text,'BM12- R4')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'BM12- R4','BM12-R4'), updated_at=1796745600000 WHERE id='6058ef24-9c5e-47eb-8341-66390929b9a3' AND (instr(body_text,'BM12- R4')>0);
--> statement-breakpoint

-- spring-2026 UO6 /meetings/spring-2026/abstracts/b5ae0700-1c35-4be2-ab63-d05c287d9cb5
-- Pairs: broad- spectrum -> broad-spectrum
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='b5ae0700-1c35-4be2-ab63-d05c287d9cb5' AND (instr(body_text,'broad- spectrum')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'broad- spectrum','broad-spectrum'), updated_at=1796745600000 WHERE id='b5ae0700-1c35-4be2-ab63-d05c287d9cb5' AND (instr(body_text,'broad- spectrum')>0);
--> statement-breakpoint

-- spring-2026 GO1 /meetings/spring-2026/abstracts/56abda3e-f49f-47c1-b126-aa867dcff83f
-- Pairs: hypoxia- inducible -> hypoxia-inducible
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='56abda3e-f49f-47c1-b126-aa867dcff83f' AND (instr(body_text,'hypoxia- inducible')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'hypoxia- inducible','hypoxia-inducible'), updated_at=1796745600000 WHERE id='56abda3e-f49f-47c1-b126-aa867dcff83f' AND (instr(body_text,'hypoxia- inducible')>0);
--> statement-breakpoint

-- spring-2026 EO1 /meetings/spring-2026/abstracts/a5cce6dd-6f48-4502-9ea7-9a2e3f97c2b4
-- Pairs: face- based -> face-based
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='a5cce6dd-6f48-4502-9ea7-9a2e3f97c2b4' AND (instr(body_text,'face- based')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'face- based','face-based'), updated_at=1796745600000 WHERE id='a5cce6dd-6f48-4502-9ea7-9a2e3f97c2b4' AND (instr(body_text,'face- based')>0);
--> statement-breakpoint

-- spring-2026 UP9 /meetings/spring-2026/abstracts/8990318c-e69c-48a4-a874-e1918a9c2235
-- Pairs: β- lactamase -> β-lactamase
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='8990318c-e69c-48a4-a874-e1918a9c2235' AND (instr(body_text,'β- lactamase')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'β- lactamase','β-lactamase'), updated_at=1796745600000 WHERE id='8990318c-e69c-48a4-a874-e1918a9c2235' AND (instr(body_text,'β- lactamase')>0);
--> statement-breakpoint

-- spring-2026 UP10 /meetings/spring-2026/abstracts/f57c82a3-f770-402e-8033-9bebaa089055
-- Pairs: Sulfamethoxazole- Trimethoprim, -> Sulfamethoxazole-Trimethoprim,
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='f57c82a3-f770-402e-8033-9bebaa089055' AND (instr(body_text,'Sulfamethoxazole- Trimethoprim,')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'Sulfamethoxazole- Trimethoprim,','Sulfamethoxazole-Trimethoprim,'), updated_at=1796745600000 WHERE id='f57c82a3-f770-402e-8033-9bebaa089055' AND (instr(body_text,'Sulfamethoxazole- Trimethoprim,')>0);
--> statement-breakpoint

-- spring-2026 UP11 /meetings/spring-2026/abstracts/79f501b3-373a-47b5-a6dd-b78abe484bb0
-- Pairs: gram- positive -> gram-positive
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='79f501b3-373a-47b5-a6dd-b78abe484bb0' AND (instr(body_text,'gram- positive')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'gram- positive','gram-positive'), updated_at=1796745600000 WHERE id='79f501b3-373a-47b5-a6dd-b78abe484bb0' AND (instr(body_text,'gram- positive')>0);
--> statement-breakpoint

-- spring-2026 UP14 /meetings/spring-2026/abstracts/9dd277b2-304b-4ff8-94c2-cefdd246280c
-- Pairs: methicillin- resistant -> methicillin-resistant
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='9dd277b2-304b-4ff8-94c2-cefdd246280c' AND (instr(body_text,'methicillin- resistant')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'methicillin- resistant','methicillin-resistant'), updated_at=1796745600000 WHERE id='9dd277b2-304b-4ff8-94c2-cefdd246280c' AND (instr(body_text,'methicillin- resistant')>0);
--> statement-breakpoint

-- spring-2026 UP16 /meetings/spring-2026/abstracts/3c733145-fc07-4a85-8c27-de13f7dc6be6
-- Pairs: tetracycline- resistant -> tetracycline-resistant; pH- dependent -> pH-dependent
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='3c733145-fc07-4a85-8c27-de13f7dc6be6' AND (instr(body_text,'tetracycline- resistant')>0 OR instr(body_text,'pH- dependent')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(body_text,'tetracycline- resistant','tetracycline-resistant'),'pH- dependent','pH-dependent'), updated_at=1796745600000 WHERE id='3c733145-fc07-4a85-8c27-de13f7dc6be6' AND (instr(body_text,'tetracycline- resistant')>0 OR instr(body_text,'pH- dependent')>0);
--> statement-breakpoint

-- spring-2026 UP18 /meetings/spring-2026/abstracts/03055189-5445-4f75-9a20-22f8fcb72a53
-- Pairs: D- glucan -> D-glucan; resistance- associated -> resistance-associated
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='03055189-5445-4f75-9a20-22f8fcb72a53' AND (instr(body_text,'D- glucan')>0 OR instr(body_text,'resistance- associated')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(body_text,'D- glucan','D-glucan'),'resistance- associated','resistance-associated'), updated_at=1796745600000 WHERE id='03055189-5445-4f75-9a20-22f8fcb72a53' AND (instr(body_text,'D- glucan')>0 OR instr(body_text,'resistance- associated')>0);
--> statement-breakpoint

-- spring-2026 UP24 /meetings/spring-2026/abstracts/83683cea-5213-455b-91f9-29da1cbc118b
-- Pairs: co- contaminant -> co-contaminant
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='83683cea-5213-455b-91f9-29da1cbc118b' AND (instr(body_text,'co- contaminant')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'co- contaminant','co-contaminant'), updated_at=1796745600000 WHERE id='83683cea-5213-455b-91f9-29da1cbc118b' AND (instr(body_text,'co- contaminant')>0);
--> statement-breakpoint

-- spring-2026 UP33 /meetings/spring-2026/abstracts/64015be9-3dc4-413a-8ce5-b9085280a840
-- Pairs: host- pathogen -> host-pathogen
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='64015be9-3dc4-413a-8ce5-b9085280a840' AND (instr(body_text,'host- pathogen')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'host- pathogen','host-pathogen'), updated_at=1796745600000 WHERE id='64015be9-3dc4-413a-8ce5-b9085280a840' AND (instr(body_text,'host- pathogen')>0);
--> statement-breakpoint

-- spring-2026 UP34 /meetings/spring-2026/abstracts/7ed2f138-c8ec-427a-9279-14cd510663e8
-- Pairs: ECAPG- only -> ECAPG-only
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='7ed2f138-c8ec-427a-9279-14cd510663e8' AND (instr(body_text,'ECAPG- only')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'ECAPG- only','ECAPG-only'), updated_at=1796745600000 WHERE id='7ed2f138-c8ec-427a-9279-14cd510663e8' AND (instr(body_text,'ECAPG- only')>0);
--> statement-breakpoint

-- spring-2026 UP39 /meetings/spring-2026/abstracts/458b4e01-21d6-4174-9c77-7ac26a5de496
-- Pairs: surface- sterilized, -> surface-sterilized,
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='458b4e01-21d6-4174-9c77-7ac26a5de496' AND (instr(body_text,'surface- sterilized,')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'surface- sterilized,','surface-sterilized,'), updated_at=1796745600000 WHERE id='458b4e01-21d6-4174-9c77-7ac26a5de496' AND (instr(body_text,'surface- sterilized,')>0);
--> statement-breakpoint

-- spring-2026 UP45 /meetings/spring-2026/abstracts/3c9d810d-c53b-418f-b0bf-22dedc73541d
-- Pairs: co- cultures. -> co-cultures.
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='3c9d810d-c53b-418f-b0bf-22dedc73541d' AND (instr(body_text,'co- cultures.')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'co- cultures.','co-cultures.'), updated_at=1796745600000 WHERE id='3c9d810d-c53b-418f-b0bf-22dedc73541d' AND (instr(body_text,'co- cultures.')>0);
--> statement-breakpoint

-- spring-2026 UP47 /meetings/spring-2026/abstracts/16e47bf0-4688-4451-9ced-5afe0dc46e9a
-- Pairs: holin- endolysin-spanin -> holin-endolysin-spanin; wild- type -> wild-type
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='16e47bf0-4688-4451-9ced-5afe0dc46e9a' AND (instr(body_text,'holin- endolysin-spanin')>0 OR instr(body_text,'wild- type')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(body_text,'holin- endolysin-spanin','holin-endolysin-spanin'),'wild- type','wild-type'), updated_at=1796745600000 WHERE id='16e47bf0-4688-4451-9ced-5afe0dc46e9a' AND (instr(body_text,'holin- endolysin-spanin')>0 OR instr(body_text,'wild- type')>0);
--> statement-breakpoint

-- spring-2026 UP51 /meetings/spring-2026/abstracts/23802725-44da-41f3-b4bf-0f720c7ed874
-- Pairs: periplasmic- spanning -> periplasmic-spanning
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='23802725-44da-41f3-b4bf-0f720c7ed874' AND (instr(body_text,'periplasmic- spanning')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'periplasmic- spanning','periplasmic-spanning'), updated_at=1796745600000 WHERE id='23802725-44da-41f3-b4bf-0f720c7ed874' AND (instr(body_text,'periplasmic- spanning')>0);
--> statement-breakpoint

-- spring-2026 UP54 /meetings/spring-2026/abstracts/34e6f97d-1590-49a4-92fb-cfa1b07b0418
-- Pairs: High- titer -> High-titer
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='34e6f97d-1590-49a4-92fb-cfa1b07b0418' AND (instr(body_text,'High- titer')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'High- titer','High-titer'), updated_at=1796745600000 WHERE id='34e6f97d-1590-49a4-92fb-cfa1b07b0418' AND (instr(body_text,'High- titer')>0);
--> statement-breakpoint

-- spring-2026 UP56 /meetings/spring-2026/abstracts/c7d4ceec-03ea-40eb-adfe-24169c164c6c
-- Pairs: antibiotic- resistant -> antibiotic-resistant
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='c7d4ceec-03ea-40eb-adfe-24169c164c6c' AND (instr(body_text,'antibiotic- resistant')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'antibiotic- resistant','antibiotic-resistant'), updated_at=1796745600000 WHERE id='c7d4ceec-03ea-40eb-adfe-24169c164c6c' AND (instr(body_text,'antibiotic- resistant')>0);
--> statement-breakpoint

-- spring-2026 UP60 /meetings/spring-2026/abstracts/fced9df3-ae30-4fc2-9ceb-a3524e846b8b
-- Pairs: 10- 4 -> 10-4; high- titer -> high-titer; double- stranded -> double-stranded; soil- borne -> soil-borne
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='fced9df3-ae30-4fc2-9ceb-a3524e846b8b' AND (instr(body_text,'10- 4')>0 OR instr(body_text,'high- titer')>0 OR instr(body_text,'double- stranded')>0 OR instr(body_text,'soil- borne')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(REPLACE(REPLACE(body_text,'10- 4','10-4'),'high- titer','high-titer'),'double- stranded','double-stranded'),'soil- borne','soil-borne'), updated_at=1796745600000 WHERE id='fced9df3-ae30-4fc2-9ceb-a3524e846b8b' AND (instr(body_text,'10- 4')>0 OR instr(body_text,'high- titer')>0 OR instr(body_text,'double- stranded')>0 OR instr(body_text,'soil- borne')>0);
--> statement-breakpoint

-- spring-2026 UP62 /meetings/spring-2026/abstracts/695fe7ac-a50c-4249-8eff-c6223dd21dbc
-- Pairs: RNA- seq -> RNA-seq
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='695fe7ac-a50c-4249-8eff-c6223dd21dbc' AND (instr(body_text,'RNA- seq')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'RNA- seq','RNA-seq'), updated_at=1796745600000 WHERE id='695fe7ac-a50c-4249-8eff-c6223dd21dbc' AND (instr(body_text,'RNA- seq')>0);
--> statement-breakpoint

-- spring-2026 UP64 /meetings/spring-2026/abstracts/82b23d64-d1e1-4e24-8af3-7ade74242131
-- Pairs: CRISPR- Cas13a -> CRISPR-Cas13a
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='82b23d64-d1e1-4e24-8af3-7ade74242131' AND (instr(body_text,'CRISPR- Cas13a')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'CRISPR- Cas13a','CRISPR-Cas13a'), updated_at=1796745600000 WHERE id='82b23d64-d1e1-4e24-8af3-7ade74242131' AND (instr(body_text,'CRISPR- Cas13a')>0);
--> statement-breakpoint

-- spring-2026 UP66 /meetings/spring-2026/abstracts/8affbad1-154c-41a3-a4b9-58380d167fce
-- Pairs: B- 2979. -> B-2979.; Auto- annotations -> Auto-annotations
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='8affbad1-154c-41a3-a4b9-58380d167fce' AND (instr(body_text,'B- 2979.')>0 OR instr(body_text,'Auto- annotations')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(body_text,'B- 2979.','B-2979.'),'Auto- annotations','Auto-annotations'), updated_at=1796745600000 WHERE id='8affbad1-154c-41a3-a4b9-58380d167fce' AND (instr(body_text,'B- 2979.')>0 OR instr(body_text,'Auto- annotations')>0);
--> statement-breakpoint

-- spring-2026 GP5 /meetings/spring-2026/abstracts/476ddb67-4ba2-4540-bed0-ceabee54f46d
-- Pairs: sub- lethal -> sub-lethal
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='476ddb67-4ba2-4540-bed0-ceabee54f46d' AND (instr(body_text,'sub- lethal')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'sub- lethal','sub-lethal'), updated_at=1796745600000 WHERE id='476ddb67-4ba2-4540-bed0-ceabee54f46d' AND (instr(body_text,'sub- lethal')>0);
--> statement-breakpoint

-- spring-2026 GP6 /meetings/spring-2026/abstracts/f58dc1c1-b711-426d-b077-ad4a4498b606
-- Pairs: Gram- positive -> Gram-positive
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='f58dc1c1-b711-426d-b077-ad4a4498b606' AND (instr(body_text,'Gram- positive')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'Gram- positive','Gram-positive'), updated_at=1796745600000 WHERE id='f58dc1c1-b711-426d-b077-ad4a4498b606' AND (instr(body_text,'Gram- positive')>0);
--> statement-breakpoint

-- spring-2026 GP8 /meetings/spring-2026/abstracts/95f4680e-c0ee-441c-91ab-734b2f6058f0
-- Pairs: Co- immunoprecipitation -> Co-immunoprecipitation
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='95f4680e-c0ee-441c-91ab-734b2f6058f0' AND (instr(body_text,'Co- immunoprecipitation')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'Co- immunoprecipitation','Co-immunoprecipitation'), updated_at=1796745600000 WHERE id='95f4680e-c0ee-441c-91ab-734b2f6058f0' AND (instr(body_text,'Co- immunoprecipitation')>0);
--> statement-breakpoint

-- spring-2026 GP10 /meetings/spring-2026/abstracts/450f3d3c-91d7-403d-9ad7-187ab2e396a0
-- Pairs: IFIT1- dependent -> IFIT1-dependent
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='450f3d3c-91d7-403d-9ad7-187ab2e396a0' AND (instr(body_text,'IFIT1- dependent')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'IFIT1- dependent','IFIT1-dependent'), updated_at=1796745600000 WHERE id='450f3d3c-91d7-403d-9ad7-187ab2e396a0' AND (instr(body_text,'IFIT1- dependent')>0);
--> statement-breakpoint

-- spring-2026 GP13 /meetings/spring-2026/abstracts/fe8f5d27-f567-4033-a3d4-a5840d21bcb7
-- Pairs: non- thermal, -> non-thermal,
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='fe8f5d27-f567-4033-a3d4-a5840d21bcb7' AND (instr(body_text,'non- thermal,')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'non- thermal,','non-thermal,'), updated_at=1796745600000 WHERE id='fe8f5d27-f567-4033-a3d4-a5840d21bcb7' AND (instr(body_text,'non- thermal,')>0);
--> statement-breakpoint

-- spring-2026 GP14 /meetings/spring-2026/abstracts/8b1f2c50-abee-402d-a62c-6e8d3fd5e0b1
-- Pairs: translation- dependent -> translation-dependent; post- transcriptional -> post-transcriptional
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='8b1f2c50-abee-402d-a62c-6e8d3fd5e0b1' AND (instr(body_text,'translation- dependent')>0 OR instr(body_text,'post- transcriptional')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(body_text,'translation- dependent','translation-dependent'),'post- transcriptional','post-transcriptional'), updated_at=1796745600000 WHERE id='8b1f2c50-abee-402d-a62c-6e8d3fd5e0b1' AND (instr(body_text,'translation- dependent')>0 OR instr(body_text,'post- transcriptional')>0);
--> statement-breakpoint

-- spring-2026 GP16 /meetings/spring-2026/abstracts/b327771f-11e5-48d0-bd95-489c9a5ba15d
-- Pairs: Whole- metagenomic -> Whole-metagenomic; population- level -> population-level
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='b327771f-11e5-48d0-bd95-489c9a5ba15d' AND (instr(body_text,'Whole- metagenomic')>0 OR instr(body_text,'population- level')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(body_text,'Whole- metagenomic','Whole-metagenomic'),'population- level','population-level'), updated_at=1796745600000 WHERE id='b327771f-11e5-48d0-bd95-489c9a5ba15d' AND (instr(body_text,'Whole- metagenomic')>0 OR instr(body_text,'population- level')>0);
--> statement-breakpoint

-- spring-2026 GP17 /meetings/spring-2026/abstracts/12d63584-4215-4be0-ad22-c7bed678fa7a
-- Pairs: Cas12- based -> Cas12-based
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='12d63584-4215-4be0-ad22-c7bed678fa7a' AND (instr(body_text,'Cas12- based')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'Cas12- based','Cas12-based'), updated_at=1796745600000 WHERE id='12d63584-4215-4be0-ad22-c7bed678fa7a' AND (instr(body_text,'Cas12- based')>0);
--> statement-breakpoint

-- spring-2026 GP23 /meetings/spring-2026/abstracts/0adf603d-9be9-47ab-8c28-f5d70e58cead
-- Pairs: vancomycin- induced -> vancomycin-induced
INSERT INTO fix20261208_abstract_hyphens SELECT * FROM abstract WHERE (id='0adf603d-9be9-47ab-8c28-f5d70e58cead' AND (instr(body_text,'vancomycin- induced')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_hyphens);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'vancomycin- induced','vancomycin-induced'), updated_at=1796745600000 WHERE id='0adf603d-9be9-47ab-8c28-f5d70e58cead' AND (instr(body_text,'vancomycin- induced')>0);
--> statement-breakpoint

-- LEFT UNCHANGED, needs a person (the joined form is a spelling choice): non- tuberculous (fall-2024), pre- clinical (fall-2024), post- menopausal (spring-2026), post- translationally (fall-2024): the books also print the fused forms nontuberculous / preclinical / postmenopausal / posttranslationally elsewhere.
-- LEFT UNCHANGED, text looks damaged in the book as well: fall-2010 abstract 12 '14-3- Surprisingly,' (a gene name lost its last character, '14-3-3'?).

-- ===== 09-abstract-typos =====
-- Abstracts: superscript exponents, restriction-enzyme names, one title typo, misspelled affiliations
-- Data fix, 2026-12-08. NOT RUN. Re-running is harmless: every WHERE also checks the current wrong value.
-- Run with the other fixes in numeric order; the undo file is the matching .undo.sql.
-- Before-images of every row this file changes go to fix20261208_abstract_typos (kept on the first run only); the undo file restores from it.
-- Exponents: the live text has '10^31' (a literal caret); the book typed the exponent with a caret too (plain-text notation for a power). Replaced by <sup>31</sup> (the same markup the abstracts already use, e.g. NH<sub>2</sub>). Carets inside restriction-site notation (GG^CC, ^GATC^, Fall 2014 OBW1) are real cut-site marks and are NOT touched.
CREATE TABLE IF NOT EXISTS fix20261208_abstract_typos AS SELECT * FROM abstract WHERE 0;
--> statement-breakpoint

-- fall-2018 UP25 /meetings/fall-2018/abstracts/26fe7e14-f586-415c-a750-3024cb7694aa: 10^31. Source: the exponent is typed as plain-text caret notation in the book itself (e.g. Fall-2018-Abstracts pdftotext -raw line 2109 '10^31'); '10^31' means 10 to the 31st, so it is set as a superscript. Nothing is added or dropped.
INSERT INTO fix20261208_abstract_typos SELECT * FROM abstract WHERE (id='26fe7e14-f586-415c-a750-3024cb7694aa' AND (instr(body_text,'10^31')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_typos);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'10^31','10<sup>31</sup>'), updated_at=1796745600000 WHERE id='26fe7e14-f586-415c-a750-3024cb7694aa' AND (instr(body_text,'10^31')>0);
--> statement-breakpoint

-- fall-2021 GP1 /meetings/fall-2021/abstracts/3228e396-2e1b-4a86-883d-0a8064d77586: 10^10, 10^7, 10^5. Source: the exponent is typed as plain-text caret notation in the book itself (e.g. Fall-2018-Abstracts pdftotext -raw line 2109 '10^31'); '10^31' means 10 to the 31st, so it is set as a superscript. Nothing is added or dropped.
INSERT INTO fix20261208_abstract_typos SELECT * FROM abstract WHERE (id='3228e396-2e1b-4a86-883d-0a8064d77586' AND (instr(body_text,'10^10')>0 OR instr(body_text,'10^7')>0 OR instr(body_text,'10^5')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_typos);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(REPLACE(body_text,'10^10','10<sup>10</sup>'),'10^7','10<sup>7</sup>'),'10^5','10<sup>5</sup>'), updated_at=1796745600000 WHERE id='3228e396-2e1b-4a86-883d-0a8064d77586' AND (instr(body_text,'10^10')>0 OR instr(body_text,'10^7')>0 OR instr(body_text,'10^5')>0);
--> statement-breakpoint

-- fall-2022 UP 10 /meetings/fall-2022/abstracts/dcc224bb-f6eb-4d53-9389-b28a9e99e275: 10^-6, 10^-5, 10^-4. Source: the exponent is typed as plain-text caret notation in the book itself (e.g. Fall-2018-Abstracts pdftotext -raw line 2109 '10^31'); '10^31' means 10 to the 31st, so it is set as a superscript. Nothing is added or dropped.
INSERT INTO fix20261208_abstract_typos SELECT * FROM abstract WHERE (id='dcc224bb-f6eb-4d53-9389-b28a9e99e275' AND (instr(body_text,'10^-6')>0 OR instr(body_text,'10^-5')>0 OR instr(body_text,'10^-4')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_typos);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(REPLACE(body_text,'10^-6','10<sup>-6</sup>'),'10^-5','10<sup>-5</sup>'),'10^-4','10<sup>-4</sup>'), updated_at=1796745600000 WHERE id='dcc224bb-f6eb-4d53-9389-b28a9e99e275' AND (instr(body_text,'10^-6')>0 OR instr(body_text,'10^-5')>0 OR instr(body_text,'10^-4')>0);
--> statement-breakpoint

-- fall-2024 UGP 15 /meetings/fall-2024/abstracts/82ae5b76-b020-40eb-b1d5-3220bd84a97d: 10^12. Source: the exponent is typed as plain-text caret notation in the book itself (e.g. Fall-2018-Abstracts pdftotext -raw line 2109 '10^31'); '10^31' means 10 to the 31st, so it is set as a superscript. Nothing is added or dropped.
INSERT INTO fix20261208_abstract_typos SELECT * FROM abstract WHERE (id='82ae5b76-b020-40eb-b1d5-3220bd84a97d' AND (instr(body_text,'10^12')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_typos);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'10^12','10<sup>12</sup>'), updated_at=1796745600000 WHERE id='82ae5b76-b020-40eb-b1d5-3220bd84a97d' AND (instr(body_text,'10^12')>0);
--> statement-breakpoint

-- fall-2024 GSP 28 /meetings/fall-2024/abstracts/8b5cb1bc-4fac-4642-966b-84d76067cd6b: 10^7, 10^8, 10^5. Source: the exponent is typed as plain-text caret notation in the book itself (e.g. Fall-2018-Abstracts pdftotext -raw line 2109 '10^31'); '10^31' means 10 to the 31st, so it is set as a superscript. Nothing is added or dropped.
INSERT INTO fix20261208_abstract_typos SELECT * FROM abstract WHERE (id='8b5cb1bc-4fac-4642-966b-84d76067cd6b' AND (instr(body_text,'10^7')>0 OR instr(body_text,'10^8')>0 OR instr(body_text,'10^5')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_typos);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(REPLACE(body_text,'10^7','10<sup>7</sup>'),'10^8','10<sup>8</sup>'),'10^5','10<sup>5</sup>'), updated_at=1796745600000 WHERE id='8b5cb1bc-4fac-4642-966b-84d76067cd6b' AND (instr(body_text,'10^7')>0 OR instr(body_text,'10^8')>0 OR instr(body_text,'10^5')>0);
--> statement-breakpoint

-- spring-2015 U20 /meetings/spring-2015/abstracts/aafe8a79-f77c-457d-befb-d6d108b160e7: 10^-4, 10^-5, 10^-3, 10^-2. Source: the exponent is typed as plain-text caret notation in the book itself (e.g. Fall-2018-Abstracts pdftotext -raw line 2109 '10^31'); '10^31' means 10 to the 31st, so it is set as a superscript. Nothing is added or dropped.
INSERT INTO fix20261208_abstract_typos SELECT * FROM abstract WHERE (id='aafe8a79-f77c-457d-befb-d6d108b160e7' AND (instr(body_text,'10^-4')>0 OR instr(body_text,'10^-5')>0 OR instr(body_text,'10^-3')>0 OR instr(body_text,'10^-2')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_typos);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(REPLACE(REPLACE(body_text,'10^-4','10<sup>-4</sup>'),'10^-5','10<sup>-5</sup>'),'10^-3','10<sup>-3</sup>'),'10^-2','10<sup>-2</sup>'), updated_at=1796745600000 WHERE id='aafe8a79-f77c-457d-befb-d6d108b160e7' AND (instr(body_text,'10^-4')>0 OR instr(body_text,'10^-5')>0 OR instr(body_text,'10^-3')>0 OR instr(body_text,'10^-2')>0);
--> statement-breakpoint

-- spring-2016 U49 /meetings/spring-2016/abstracts/1663cc8a-0bc5-41b2-9ecf-fc89ed5569c6: 10^31, 10^9. Source: the exponent is typed as plain-text caret notation in the book itself (e.g. Fall-2018-Abstracts pdftotext -raw line 2109 '10^31'); '10^31' means 10 to the 31st, so it is set as a superscript. Nothing is added or dropped.
INSERT INTO fix20261208_abstract_typos SELECT * FROM abstract WHERE (id='1663cc8a-0bc5-41b2-9ecf-fc89ed5569c6' AND (instr(body_text,'10^31')>0 OR instr(body_text,'10^9')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_typos);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(body_text,'10^31','10<sup>31</sup>'),'10^9','10<sup>9</sup>'), updated_at=1796745600000 WHERE id='1663cc8a-0bc5-41b2-9ecf-fc89ed5569c6' AND (instr(body_text,'10^31')>0 OR instr(body_text,'10^9')>0);
--> statement-breakpoint

-- spring-2017 U38 /meetings/spring-2017/abstracts/4fe8379b-e519-4aed-9df6-f7b42f557c8f: 10^34. Source: the exponent is typed as plain-text caret notation in the book itself (e.g. Fall-2018-Abstracts pdftotext -raw line 2109 '10^31'); '10^31' means 10 to the 31st, so it is set as a superscript. Nothing is added or dropped.
INSERT INTO fix20261208_abstract_typos SELECT * FROM abstract WHERE (id='4fe8379b-e519-4aed-9df6-f7b42f557c8f' AND (instr(body_text,'10^34')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_typos);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'10^34','10<sup>34</sup>'), updated_at=1796745600000 WHERE id='4fe8379b-e519-4aed-9df6-f7b42f557c8f' AND (instr(body_text,'10^34')>0);
--> statement-breakpoint

-- spring-2022 UG P20 /meetings/spring-2022/abstracts/491bd716-bbef-44ac-969e-79784f83f2c7: 10^9. Source: the exponent is typed as plain-text caret notation in the book itself (e.g. Fall-2018-Abstracts pdftotext -raw line 2109 '10^31'); '10^31' means 10 to the 31st, so it is set as a superscript. Nothing is added or dropped.
INSERT INTO fix20261208_abstract_typos SELECT * FROM abstract WHERE (id='491bd716-bbef-44ac-969e-79784f83f2c7' AND (instr(body_text,'10^9')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_typos);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'10^9','10<sup>9</sup>'), updated_at=1796745600000 WHERE id='491bd716-bbef-44ac-969e-79784f83f2c7' AND (instr(body_text,'10^9')>0);
--> statement-breakpoint

-- spring-2022 UG P21 /meetings/spring-2022/abstracts/cd5f842f-0c31-480b-8f78-8b55babe8869: 10^7. Source: the exponent is typed as plain-text caret notation in the book itself (e.g. Fall-2018-Abstracts pdftotext -raw line 2109 '10^31'); '10^31' means 10 to the 31st, so it is set as a superscript. Nothing is added or dropped.
INSERT INTO fix20261208_abstract_typos SELECT * FROM abstract WHERE (id='cd5f842f-0c31-480b-8f78-8b55babe8869' AND (instr(body_text,'10^7')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_typos);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'10^7','10<sup>7</sup>'), updated_at=1796745600000 WHERE id='cd5f842f-0c31-480b-8f78-8b55babe8869' AND (instr(body_text,'10^7')>0);
--> statement-breakpoint

-- spring-2023 UP 17 /meetings/spring-2023/abstracts/9eb1a54f-7db9-44f8-8f6a-aa52e9112c61: 10^31. Source: the exponent is typed as plain-text caret notation in the book itself (e.g. Fall-2018-Abstracts pdftotext -raw line 2109 '10^31'); '10^31' means 10 to the 31st, so it is set as a superscript. Nothing is added or dropped.
INSERT INTO fix20261208_abstract_typos SELECT * FROM abstract WHERE (id='9eb1a54f-7db9-44f8-8f6a-aa52e9112c61' AND (instr(body_text,'10^31')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_typos);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'10^31','10<sup>31</sup>'), updated_at=1796745600000 WHERE id='9eb1a54f-7db9-44f8-8f6a-aa52e9112c61' AND (instr(body_text,'10^31')>0);
--> statement-breakpoint

-- spring-2023 UP 21 /meetings/spring-2023/abstracts/67e59de6-3da6-4f64-9452-596e3c0f6c9e: 10^31. Source: the exponent is typed as plain-text caret notation in the book itself (e.g. Fall-2018-Abstracts pdftotext -raw line 2109 '10^31'); '10^31' means 10 to the 31st, so it is set as a superscript. Nothing is added or dropped.
INSERT INTO fix20261208_abstract_typos SELECT * FROM abstract WHERE (id='67e59de6-3da6-4f64-9452-596e3c0f6c9e' AND (instr(body_text,'10^31')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_typos);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'10^31','10<sup>31</sup>'), updated_at=1796745600000 WHERE id='67e59de6-3da6-4f64-9452-596e3c0f6c9e' AND (instr(body_text,'10^31')>0);
--> statement-breakpoint

-- spring-2023 UP 23 /meetings/spring-2023/abstracts/3540c40a-4f75-4efd-8ab4-69ae73f86c85: 10^31. Source: the exponent is typed as plain-text caret notation in the book itself (e.g. Fall-2018-Abstracts pdftotext -raw line 2109 '10^31'); '10^31' means 10 to the 31st, so it is set as a superscript. Nothing is added or dropped.
INSERT INTO fix20261208_abstract_typos SELECT * FROM abstract WHERE (id='3540c40a-4f75-4efd-8ab4-69ae73f86c85' AND (instr(body_text,'10^31')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_typos);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'10^31','10<sup>31</sup>'), updated_at=1796745600000 WHERE id='3540c40a-4f75-4efd-8ab4-69ae73f86c85' AND (instr(body_text,'10^31')>0);
--> statement-breakpoint

-- spring-2026 UP55 /meetings/spring-2026/abstracts/8096f037-a627-425f-b1e1-29bfa40539a4: 10^6. Source: the exponent is typed as plain-text caret notation in the book itself (e.g. Fall-2018-Abstracts pdftotext -raw line 2109 '10^31'); '10^31' means 10 to the 31st, so it is set as a superscript. Nothing is added or dropped.
INSERT INTO fix20261208_abstract_typos SELECT * FROM abstract WHERE (id='8096f037-a627-425f-b1e1-29bfa40539a4' AND (instr(body_text,'10^6')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_typos);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'10^6','10<sup>6</sup>'), updated_at=1796745600000 WHERE id='8096f037-a627-425f-b1e1-29bfa40539a4' AND (instr(body_text,'10^6')>0);
--> statement-breakpoint

-- spring-2023 UP 15 /meetings/spring-2023/abstracts/9f19c87d-0f8b-4a05-8c44-bdb59380680d: Haelll -> HaeIII, Nspl -> NspI, Sall -> SalI, Msel -> MseI, Sacll -> SacII. Source: restriction-enzyme names are HaeIII, NspI, SalI, MseI, SacII (capital I, not lower-case L). The Spring 2023 book prints them correctly elsewhere (Spring-2023-Abstracts pdftotext -raw lines 883 'NspI SacII SalI' and 903 'HaeIII') and the Spring 2022 and 2024 abstracts of the same work print 'HaeIII, NspI, SalI, SacII'.
INSERT INTO fix20261208_abstract_typos SELECT * FROM abstract WHERE (id='9f19c87d-0f8b-4a05-8c44-bdb59380680d' AND (instr(body_text,'Haelll')>0 OR instr(body_text,'Nspl')>0 OR instr(body_text,'Sall')>0 OR instr(body_text,'Msel')>0 OR instr(body_text,'Sacll')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_typos);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(body_text,'Haelll','HaeIII'),'Nspl','NspI'),'Sall','SalI'),'Msel','MseI'),'Sacll','SacII'), updated_at=1796745600000 WHERE id='9f19c87d-0f8b-4a05-8c44-bdb59380680d' AND (instr(body_text,'Haelll')>0 OR instr(body_text,'Nspl')>0 OR instr(body_text,'Sall')>0 OR instr(body_text,'Msel')>0 OR instr(body_text,'Sacll')>0);
--> statement-breakpoint

-- spring-2023 UP 19 /meetings/spring-2023/abstracts/ae4d36b8-b939-4029-843e-1c81bcd204f5: Haelll -> HaeIII, Nspl -> NspI, Msel -> MseI, Sacll -> SacII. Source: restriction-enzyme names are HaeIII, NspI, SalI, MseI, SacII (capital I, not lower-case L). The Spring 2023 book prints them correctly elsewhere (Spring-2023-Abstracts pdftotext -raw lines 883 'NspI SacII SalI' and 903 'HaeIII') and the Spring 2022 and 2024 abstracts of the same work print 'HaeIII, NspI, SalI, SacII'.
INSERT INTO fix20261208_abstract_typos SELECT * FROM abstract WHERE (id='ae4d36b8-b939-4029-843e-1c81bcd204f5' AND (instr(body_text,'Haelll')>0 OR instr(body_text,'Nspl')>0 OR instr(body_text,'Msel')>0 OR instr(body_text,'Sacll')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_typos);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(REPLACE(REPLACE(body_text,'Haelll','HaeIII'),'Nspl','NspI'),'Msel','MseI'),'Sacll','SacII'), updated_at=1796745600000 WHERE id='ae4d36b8-b939-4029-843e-1c81bcd204f5' AND (instr(body_text,'Haelll')>0 OR instr(body_text,'Nspl')>0 OR instr(body_text,'Msel')>0 OR instr(body_text,'Sacll')>0);
--> statement-breakpoint

-- spring-2023 UP 20 /meetings/spring-2023/abstracts/f6db6715-4d71-401b-ace6-8a9cbd23e0ab: Haelll -> HaeIII, Nspl -> NspI, Msel -> MseI, Sacll -> SacII. Source: restriction-enzyme names are HaeIII, NspI, SalI, MseI, SacII (capital I, not lower-case L). The Spring 2023 book prints them correctly elsewhere (Spring-2023-Abstracts pdftotext -raw lines 883 'NspI SacII SalI' and 903 'HaeIII') and the Spring 2022 and 2024 abstracts of the same work print 'HaeIII, NspI, SalI, SacII'.
INSERT INTO fix20261208_abstract_typos SELECT * FROM abstract WHERE (id='f6db6715-4d71-401b-ace6-8a9cbd23e0ab' AND (instr(body_text,'Haelll')>0 OR instr(body_text,'Nspl')>0 OR instr(body_text,'Msel')>0 OR instr(body_text,'Sacll')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_typos);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(REPLACE(REPLACE(REPLACE(body_text,'Haelll','HaeIII'),'Nspl','NspI'),'Msel','MseI'),'Sacll','SacII'), updated_at=1796745600000 WHERE id='f6db6715-4d71-401b-ace6-8a9cbd23e0ab' AND (instr(body_text,'Haelll')>0 OR instr(body_text,'Nspl')>0 OR instr(body_text,'Msel')>0 OR instr(body_text,'Sacll')>0);
--> statement-breakpoint

-- spring-2022 UG P16 /meetings/spring-2022/abstracts/3ad3f2b7-db45-448d-84d6-7ee9d29fa6c7: Sall -> SalI. Source: restriction-enzyme names are HaeIII, NspI, SalI, MseI, SacII (capital I, not lower-case L). The Spring 2023 book prints them correctly elsewhere (Spring-2023-Abstracts pdftotext -raw lines 883 'NspI SacII SalI' and 903 'HaeIII') and the Spring 2022 and 2024 abstracts of the same work print 'HaeIII, NspI, SalI, SacII'.
INSERT INTO fix20261208_abstract_typos SELECT * FROM abstract WHERE (id='3ad3f2b7-db45-448d-84d6-7ee9d29fa6c7' AND (instr(body_text,'Sall')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_typos);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'Sall','SalI'), updated_at=1796745600000 WHERE id='3ad3f2b7-db45-448d-84d6-7ee9d29fa6c7' AND (instr(body_text,'Sall')>0);
--> statement-breakpoint

-- spring-2024 UP61 /meetings/spring-2024/abstracts/e8b0a2e3-d851-42d5-894c-719b3e718fb6: Sall -> SalI. Source: restriction-enzyme names are HaeIII, NspI, SalI, MseI, SacII (capital I, not lower-case L). The Spring 2023 book prints them correctly elsewhere (Spring-2023-Abstracts pdftotext -raw lines 883 'NspI SacII SalI' and 903 'HaeIII') and the Spring 2022 and 2024 abstracts of the same work print 'HaeIII, NspI, SalI, SacII'.
INSERT INTO fix20261208_abstract_typos SELECT * FROM abstract WHERE (id='e8b0a2e3-d851-42d5-894c-719b3e718fb6' AND (instr(body_text,'Sall')>0)) AND id NOT IN (SELECT id FROM fix20261208_abstract_typos);
--> statement-breakpoint
UPDATE abstract SET body_text=REPLACE(body_text,'Sall','SalI'), updated_at=1796745600000 WHERE id='e8b0a2e3-d851-42d5-894c-719b3e718fb6' AND (instr(body_text,'Sall')>0);
--> statement-breakpoint

-- fall-2025 GP12 /meetings/fall-2025/abstracts/4f8c7560-0999-4623-8182-9bc70a4a6224: title 'Acinetobacter baumanni' -> 'baumannii'. Source: the same book prints 'baumannii' 11 times (Fall-2025-Abstracts pdftotext -raw); the species is Acinetobacter baumannii.
INSERT INTO fix20261208_abstract_typos SELECT * FROM abstract WHERE (id='4f8c7560-0999-4623-8182-9bc70a4a6224' AND instr(title,'Acinetobacter baumanni </em>')>0) AND id NOT IN (SELECT id FROM fix20261208_abstract_typos);
--> statement-breakpoint
UPDATE abstract SET title=REPLACE(title,'Acinetobacter baumanni </em>','Acinetobacter baumannii</em>'), updated_at=1796745600000 WHERE id='4f8c7560-0999-4623-8182-9bc70a4a6224' AND instr(title,'Acinetobacter baumanni </em>')>0;
--> statement-breakpoint

-- NEEDS A PERSON: the Fall 2021 keynote 'affiliations' that hold job titles are printed that way in the book; the institution is not given in full. 'Sorcerer's Cave' abstracts and the duplicate Spring 2017 U6/U24 (same title, authors and text, both in the book) are as printed.

-- ===== 09b-affiliation-typos =====
-- Abstract affiliations: Univeristy, Delmar College, A&M AgriLife Research
-- Data fix, 2026-12-08. NOT RUN. Re-running is harmless: every WHERE also checks the current wrong value.
-- Run with the other fixes in numeric order; the undo file is the matching .undo.sql.
-- Before-images of every row this file changes go to fix20261208_affiliation (kept on the first run only); the undo file restores from it.
-- Keyed on the abstract id (from the live site) and the exact wrong text; table affiliation has id, abstract_id, ordinal, institution.
CREATE TABLE IF NOT EXISTS fix20261208_affiliation AS SELECT * FROM affiliation WHERE 0;
--> statement-breakpoint

-- fall-2017 P24 /meetings/fall-2017/abstracts/18b2270a-be76-442d-83b0-54462d2802bc: 'Univeristy' -> 'University'. Source: the same book prints 'University' everywhere else (Fall-2017-Abstracts pdftotext -raw).
INSERT INTO fix20261208_affiliation SELECT * FROM affiliation WHERE (abstract_id='18b2270a-be76-442d-83b0-54462d2802bc' AND instr(institution,'Univeristy')>0) AND id NOT IN (SELECT id FROM fix20261208_affiliation);
--> statement-breakpoint
UPDATE affiliation SET institution=REPLACE(institution,'Univeristy','University') WHERE abstract_id='18b2270a-be76-442d-83b0-54462d2802bc' AND instr(institution,'Univeristy')>0;
--> statement-breakpoint

-- fall-2022 GS P12 /meetings/fall-2022/abstracts/9c20635e-e069-4483-9076-f7d647464d31: 'Univeristy' -> 'University'. Source: Fall-2022 book prints 'University of Texas at Dallas' on other rows.
INSERT INTO fix20261208_affiliation SELECT * FROM affiliation WHERE (abstract_id='9c20635e-e069-4483-9076-f7d647464d31' AND instr(institution,'Univeristy')>0) AND id NOT IN (SELECT id FROM fix20261208_affiliation);
--> statement-breakpoint
UPDATE affiliation SET institution=REPLACE(institution,'Univeristy','University') WHERE abstract_id='9c20635e-e069-4483-9076-f7d647464d31' AND instr(institution,'Univeristy')>0;
--> statement-breakpoint

-- fall-2024 GSP 11 /meetings/fall-2024/abstracts/6a196226-4ee1-4359-ba66-e17ae069659d: 'Univeristy' -> 'University'. Source: same.
INSERT INTO fix20261208_affiliation SELECT * FROM affiliation WHERE (abstract_id='6a196226-4ee1-4359-ba66-e17ae069659d' AND instr(institution,'Univeristy')>0) AND id NOT IN (SELECT id FROM fix20261208_affiliation);
--> statement-breakpoint
UPDATE affiliation SET institution=REPLACE(institution,'Univeristy','University') WHERE abstract_id='6a196226-4ee1-4359-ba66-e17ae069659d' AND instr(institution,'Univeristy')>0;
--> statement-breakpoint

-- fall-2026 C-GRAD P36 /meetings/fall-2026/abstracts/226d6293-61af-4729-b7c4-0a1fc98d8fcb: 'Univeristy' -> 'University'. Source: same.
INSERT INTO fix20261208_affiliation SELECT * FROM affiliation WHERE (abstract_id='226d6293-61af-4729-b7c4-0a1fc98d8fcb' AND instr(institution,'Univeristy')>0) AND id NOT IN (SELECT id FROM fix20261208_affiliation);
--> statement-breakpoint
UPDATE affiliation SET institution=REPLACE(institution,'Univeristy','University') WHERE abstract_id='226d6293-61af-4729-b7c4-0a1fc98d8fcb' AND instr(institution,'Univeristy')>0;
--> statement-breakpoint

-- spring-2024 UP30 /meetings/spring-2024/abstracts/c4d2b6de-48b9-4d94-8a02-7db23159fe8e: 'Univeristy' -> 'University'. Source: same.
INSERT INTO fix20261208_affiliation SELECT * FROM affiliation WHERE (abstract_id='c4d2b6de-48b9-4d94-8a02-7db23159fe8e' AND instr(institution,'Univeristy')>0) AND id NOT IN (SELECT id FROM fix20261208_affiliation);
--> statement-breakpoint
UPDATE affiliation SET institution=REPLACE(institution,'Univeristy','University') WHERE abstract_id='c4d2b6de-48b9-4d94-8a02-7db23159fe8e' AND instr(institution,'Univeristy')>0;
--> statement-breakpoint

-- spring-2026 EO2 /meetings/spring-2026/abstracts/b0cddfd4-ba59-438e-b414-be00493f9702: 'Univeristy' -> 'University'. Source: same.
INSERT INTO fix20261208_affiliation SELECT * FROM affiliation WHERE (abstract_id='b0cddfd4-ba59-438e-b414-be00493f9702' AND instr(institution,'Univeristy')>0) AND id NOT IN (SELECT id FROM fix20261208_affiliation);
--> statement-breakpoint
UPDATE affiliation SET institution=REPLACE(institution,'Univeristy','University') WHERE abstract_id='b0cddfd4-ba59-438e-b414-be00493f9702' AND instr(institution,'Univeristy')>0;
--> statement-breakpoint

-- spring-2026 UP24 /meetings/spring-2026/abstracts/83683cea-5213-455b-91f9-29da1cbc118b: 'Univeristy' -> 'University'. Source: same.
INSERT INTO fix20261208_affiliation SELECT * FROM affiliation WHERE (abstract_id='83683cea-5213-455b-91f9-29da1cbc118b' AND instr(institution,'Univeristy')>0) AND id NOT IN (SELECT id FROM fix20261208_affiliation);
--> statement-breakpoint
UPDATE affiliation SET institution=REPLACE(institution,'Univeristy','University') WHERE abstract_id='83683cea-5213-455b-91f9-29da1cbc118b' AND instr(institution,'Univeristy')>0;
--> statement-breakpoint

-- fall-2021 UP1 /meetings/fall-2021/abstracts/f2b7bd66-7534-48b5-a0d5-f89002bb6575: 'Delmar College' -> 'Del Mar College'. Source: the college is Del Mar College: Spring 2018 program prints 'Del Mar College' (uploads/Spring-2018-Program-Texas-Branch-ASM.pdf, Secretary block and sponsor list).
INSERT INTO fix20261208_affiliation SELECT * FROM affiliation WHERE (abstract_id='f2b7bd66-7534-48b5-a0d5-f89002bb6575' AND instr(institution,'Delmar College')>0) AND id NOT IN (SELECT id FROM fix20261208_affiliation);
--> statement-breakpoint
UPDATE affiliation SET institution=REPLACE(institution,'Delmar College','Del Mar College') WHERE abstract_id='f2b7bd66-7534-48b5-a0d5-f89002bb6575' AND instr(institution,'Delmar College')>0;
--> statement-breakpoint

-- fall-2021 UP4 /meetings/fall-2021/abstracts/cc8875c5-0278-4597-8e3a-74fdcfff4a1f: 'Delmar College' -> 'Del Mar College'. Source: same.
INSERT INTO fix20261208_affiliation SELECT * FROM affiliation WHERE (abstract_id='cc8875c5-0278-4597-8e3a-74fdcfff4a1f' AND instr(institution,'Delmar College')>0) AND id NOT IN (SELECT id FROM fix20261208_affiliation);
--> statement-breakpoint
UPDATE affiliation SET institution=REPLACE(institution,'Delmar College','Del Mar College') WHERE abstract_id='cc8875c5-0278-4597-8e3a-74fdcfff4a1f' AND instr(institution,'Delmar College')>0;
--> statement-breakpoint

-- fall-2021 UP10 /meetings/fall-2021/abstracts/2124242f-9628-47c3-881a-5d3f91557942: 'Delmar College' -> 'Del Mar College'. Source: same.
INSERT INTO fix20261208_affiliation SELECT * FROM affiliation WHERE (abstract_id='2124242f-9628-47c3-881a-5d3f91557942' AND instr(institution,'Delmar College')>0) AND id NOT IN (SELECT id FROM fix20261208_affiliation);
--> statement-breakpoint
UPDATE affiliation SET institution=REPLACE(institution,'Delmar College','Del Mar College') WHERE abstract_id='2124242f-9628-47c3-881a-5d3f91557942' AND instr(institution,'Delmar College')>0;
--> statement-breakpoint

-- fall-2021 UP11 /meetings/fall-2021/abstracts/c27006c2-f955-4210-84b7-082a39016e72: 'Delmar College' -> 'Del Mar College'. Source: same.
INSERT INTO fix20261208_affiliation SELECT * FROM affiliation WHERE (abstract_id='c27006c2-f955-4210-84b7-082a39016e72' AND instr(institution,'Delmar College')>0) AND id NOT IN (SELECT id FROM fix20261208_affiliation);
--> statement-breakpoint
UPDATE affiliation SET institution=REPLACE(institution,'Delmar College','Del Mar College') WHERE abstract_id='c27006c2-f955-4210-84b7-082a39016e72' AND instr(institution,'Delmar College')>0;
--> statement-breakpoint

-- spring-2023 UP 17 /meetings/spring-2023/abstracts/9eb1a54f-7db9-44f8-8f6a-aa52e9112c61: 'Delmar College' -> 'Del Mar College'. Source: same.
INSERT INTO fix20261208_affiliation SELECT * FROM affiliation WHERE (abstract_id='9eb1a54f-7db9-44f8-8f6a-aa52e9112c61' AND instr(institution,'Delmar College')>0) AND id NOT IN (SELECT id FROM fix20261208_affiliation);
--> statement-breakpoint
UPDATE affiliation SET institution=REPLACE(institution,'Delmar College','Del Mar College') WHERE abstract_id='9eb1a54f-7db9-44f8-8f6a-aa52e9112c61' AND instr(institution,'Delmar College')>0;
--> statement-breakpoint

-- fall-2025 UP6 /meetings/fall-2025/abstracts/0c6e769b-826b-40ba-98c0-339b0a78524d: 'A&M AgriLife Research' -> 'Texas A&M AgriLife Research'. Source: the same books print 'Texas A&M AgriLife Research, Stephenville' (Spring 2023 UP 09, GP 14; Fall 2018 #3).
INSERT INTO fix20261208_affiliation SELECT * FROM affiliation WHERE (abstract_id='0c6e769b-826b-40ba-98c0-339b0a78524d' AND instr(institution,'A&M AgriLife Research')>0 AND instr(institution,'Texas A&M AgriLife')=0) AND id NOT IN (SELECT id FROM fix20261208_affiliation);
--> statement-breakpoint
UPDATE affiliation SET institution=REPLACE(institution,'A&M AgriLife Research','Texas A&M AgriLife Research') WHERE abstract_id='0c6e769b-826b-40ba-98c0-339b0a78524d' AND instr(institution,'A&M AgriLife Research')>0 AND instr(institution,'Texas A&M AgriLife')=0;
--> statement-breakpoint


