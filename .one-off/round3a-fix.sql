-- round3a fix: spring-2016, spring-2015, spring-2018, fall-2022, spring-2017, fall-2026 named defects plus the scan finds. Review before running. Re-running is a no-op.
-- One statement per line, keyed by abstract or author id and guarded by the old values. Inserted ids are 'fix-r3a-<tag>-f<n>'. abstract.updated_at is not touched.
-- spring-2016 oral 7 Pediococcus (7f8da70b): 3 affiliations as printed, links Carroll 1, Pandey 2, McFarlin 3, Azad 3, Choudhary 1
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='7f8da70b-7d56-49e0-8dac-92b1c35f3e63') AND substr(affiliation_id,1,4)<>'fix-';
DELETE FROM affiliation WHERE abstract_id='7f8da70b-7d56-49e0-8dac-92b1c35f3e63' AND substr(id,1,4)<>'fix-';
INSERT OR IGNORE INTO affiliation(id, abstract_id, ordinal, institution) VALUES ('fix-r3a-s16o7-f1', '7f8da70b-7d56-49e0-8dac-92b1c35f3e63', 1, 'Dept. of Biological Sciences, Sam Houston State University, Huntsville, Texas 77341');
INSERT OR IGNORE INTO affiliation(id, abstract_id, ordinal, institution) VALUES ('fix-r3a-s16o7-f2', '7f8da70b-7d56-49e0-8dac-92b1c35f3e63', 2, 'Dept. of Biological Sciences, University of North Texas, Denton, Texas 76203');
INSERT OR IGNORE INTO affiliation(id, abstract_id, ordinal, institution) VALUES ('fix-r3a-s16o7-f3', '7f8da70b-7d56-49e0-8dac-92b1c35f3e63', 3, 'Kinesiology, University of North Texas, Denton, Texas 76203');
INSERT OR IGNORE INTO author_affiliation(author_id, affiliation_id) SELECT a.id, f.id FROM author a JOIN affiliation f ON f.abstract_id=a.abstract_id WHERE a.abstract_id='7f8da70b-7d56-49e0-8dac-92b1c35f3e63' AND substr(f.id,1,8)='fix-r3a-' AND (a.ordinal || '-' || f.ordinal) IN ('1-1', '2-2', '3-3', '4-3', '5-1');
-- spring-2016 G2 (127ba53e): 3 affiliations as printed, links Fleming 1,2, Chahin 1, Rumbaugh 1,2,3
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='127ba53e-2950-4902-8e9d-0420a2606898') AND substr(affiliation_id,1,4)<>'fix-';
DELETE FROM affiliation WHERE abstract_id='127ba53e-2950-4902-8e9d-0420a2606898' AND substr(id,1,4)<>'fix-';
INSERT OR IGNORE INTO affiliation(id, abstract_id, ordinal, institution) VALUES ('fix-r3a-s16g2-f1', '127ba53e-2950-4902-8e9d-0420a2606898', 1, 'Department of Surgery, Texas Tech University Health Sciences Center, Lubbock, Texas');
INSERT OR IGNORE INTO affiliation(id, abstract_id, ordinal, institution) VALUES ('fix-r3a-s16g2-f2', '127ba53e-2950-4902-8e9d-0420a2606898', 2, 'Department of Immunology and Molecular Microbiology, Texas Tech University Health Sciences Center, Lubbock, Texas');
INSERT OR IGNORE INTO affiliation(id, abstract_id, ordinal, institution) VALUES ('fix-r3a-s16g2-f3', '127ba53e-2950-4902-8e9d-0420a2606898', 3, 'TTUHSC Surgery Burn Center of Research Excellence, Texas Tech University Health Sciences Center, Lubbock, Texas');
INSERT OR IGNORE INTO author_affiliation(author_id, affiliation_id) SELECT a.id, f.id FROM author a JOIN affiliation f ON f.abstract_id=a.abstract_id WHERE a.abstract_id='127ba53e-2950-4902-8e9d-0420a2606898' AND substr(f.id,1,8)='fix-r3a-' AND (a.ordinal || '-' || f.ordinal) IN ('1-1', '1-2', '2-1', '3-1', '3-2', '3-3');
-- spring-2015 G3 (7cd0ba66): merged row split in 3 (Copenhagen is 3 by the PDF word boxes), links Fleming 1, Trivedi 3, Chahin 1, Rumbaugh 1,2
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='7cd0ba66-59e7-48e4-aba2-7ce6f71d8e33') AND substr(affiliation_id,1,4)<>'fix-';
DELETE FROM affiliation WHERE abstract_id='7cd0ba66-59e7-48e4-aba2-7ce6f71d8e33' AND substr(id,1,4)<>'fix-';
INSERT OR IGNORE INTO affiliation(id, abstract_id, ordinal, institution) VALUES ('fix-r3a-s15g3-f1', '7cd0ba66-59e7-48e4-aba2-7ce6f71d8e33', 1, 'Department of Surgery, Texas Tech University Health Sciences Center, Lubbock, Texas');
INSERT OR IGNORE INTO affiliation(id, abstract_id, ordinal, institution) VALUES ('fix-r3a-s15g3-f2', '7cd0ba66-59e7-48e4-aba2-7ce6f71d8e33', 2, 'TTUHSC Surgery Burn Center of Research Excellence, Texas Tech University Health Sciences Center, Lubbock, Texas');
INSERT OR IGNORE INTO affiliation(id, abstract_id, ordinal, institution) VALUES ('fix-r3a-s15g3-f3', '7cd0ba66-59e7-48e4-aba2-7ce6f71d8e33', 3, 'Department of Biology, University of Copenhagen, Denmark');
INSERT OR IGNORE INTO author_affiliation(author_id, affiliation_id) SELECT a.id, f.id FROM author a JOIN affiliation f ON f.abstract_id=a.abstract_id WHERE a.abstract_id='7cd0ba66-59e7-48e4-aba2-7ce6f71d8e33' AND substr(f.id,1,8)='fix-r3a-' AND (a.ordinal || '-' || f.ordinal) IN ('1-1', '2-3', '3-1', '4-1', '4-2');
-- spring-2018 oral 2 CRISPR (569d8a29): the shared university goes on both departments, the unlinked university row is deleted
UPDATE affiliation SET institution='Department of Biological Sciences, Sam Houston State University, Huntsville, Texas 77341' WHERE abstract_id='569d8a29-5e3f-49d2-b7cb-e444f5613cdf' AND ordinal=1 AND institution='Department of Biological Sciences';
UPDATE affiliation SET institution='Department of Computer Science, Sam Houston State University, Huntsville, Texas 77341' WHERE abstract_id='569d8a29-5e3f-49d2-b7cb-e444f5613cdf' AND ordinal=2 AND institution='Department of Computer Science';
DELETE FROM affiliation WHERE id='a39f8edf-ed20-40d3-9261-4057c29131f3' AND abstract_id='569d8a29-5e3f-49d2-b7cb-e444f5613cdf' AND institution='Sam Houston State University, Huntsville, Texas 77341' AND NOT EXISTS (SELECT 1 FROM author_affiliation aa WHERE aa.affiliation_id='a39f8edf-ed20-40d3-9261-4057c29131f3');
-- fall-2022 GS P41 (75a0e821): one row with inline markers split in 2, links Peterson 1, Niruala 2, Chang 1
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='75a0e821-d635-4768-9aae-543654a9130f') AND substr(affiliation_id,1,4)<>'fix-';
DELETE FROM affiliation WHERE abstract_id='75a0e821-d635-4768-9aae-543654a9130f' AND substr(id,1,4)<>'fix-';
INSERT OR IGNORE INTO affiliation(id, abstract_id, ordinal, institution) VALUES ('fix-r3a-f22p41-f1', '75a0e821-d635-4768-9aae-543654a9130f', 1, 'University of Texas at Arlington');
INSERT OR IGNORE INTO affiliation(id, abstract_id, ordinal, institution) VALUES ('fix-r3a-f22p41-f2', '75a0e821-d635-4768-9aae-543654a9130f', 2, 'Northwestern University Feinberg School of Medicine');
INSERT OR IGNORE INTO author_affiliation(author_id, affiliation_id) SELECT a.id, f.id FROM author a JOIN affiliation f ON f.abstract_id=a.abstract_id WHERE a.abstract_id='75a0e821-d635-4768-9aae-543654a9130f' AND substr(f.id,1,8)='fix-r3a-' AND (a.ordinal || '-' || f.ordinal) IN ('1-1', '2-2', '3-1');
-- fall-2022 UP1 (57c9983f): degree stored as surname
UPDATE author SET first_name='Lyndsy', last_name='Stacy' WHERE id='01c03114-5322-4985-87e9-2e68c372766f' AND first_name='Lyndsy Stacy' AND last_name='B.S.';
-- fall-2022 UP1 (57c9983f): degree stored as surname
UPDATE author SET first_name='Davida', last_name='Smyth' WHERE id='e7dfd3a2-c566-44d4-acf8-8c31abf97ea7' AND first_name='Davida Smyth' AND last_name='Ph.D.';
-- fall-2022 GS P35 (d60a3063): delete the two unused duplicate UNT rows (2, 3) and renumber 4->2, 5->3, links unchanged (Coxe 1, Liu, Vasireddy, Pandi 2, Azad 3)
DELETE FROM affiliation WHERE id IN ('7ed824ca-6080-4db4-b5d7-a1cb45b0ee56','7b29863e-bf63-4ad8-8b1d-ecae480bb3ff') AND abstract_id='d60a3063-8f1a-48b9-97c4-75f37f6f210d' AND institution='University of North Texas' AND NOT EXISTS (SELECT 1 FROM author_affiliation aa WHERE aa.affiliation_id=affiliation.id);
UPDATE affiliation SET ordinal=2 WHERE id='0d0ff17d-65d3-4cc1-a647-cf48d1fe3260' AND abstract_id='d60a3063-8f1a-48b9-97c4-75f37f6f210d' AND ordinal=4 AND NOT EXISTS (SELECT 1 FROM affiliation g WHERE g.abstract_id='d60a3063-8f1a-48b9-97c4-75f37f6f210d' AND g.ordinal=2);
UPDATE affiliation SET ordinal=3 WHERE id='639c4500-c51c-4912-b04f-e2cdc9d5dffb' AND abstract_id='d60a3063-8f1a-48b9-97c4-75f37f6f210d' AND ordinal=5 AND NOT EXISTS (SELECT 1 FROM affiliation g WHERE g.abstract_id='d60a3063-8f1a-48b9-97c4-75f37f6f210d' AND g.ordinal=3);
-- spring-2017 U32 (a1661720): stray space before the registered sign
UPDATE abstract SET body_text=replace(body_text, 'E-test ®.', 'E-test®.') WHERE id='a1661720-8fc0-40c2-be35-fec23fb80279' AND instr(body_text, 'E-test ®.')>0;
-- fall-2026 A-GRAD P16 (7c260f1e): Presenter Index names Fahadul Alam (ordinal 2)
UPDATE author SET is_presenting=1 WHERE id='885b15f1-2da8-4d12-be56-bf101a42b165' AND is_presenting=0;
UPDATE author SET is_presenting=0 WHERE id='f559b33e-3f95-468d-b4ed-77f7e95cb05a' AND is_presenting=1 AND EXISTS (SELECT 1 FROM author b WHERE b.id='885b15f1-2da8-4d12-be56-bf101a42b165' AND b.is_presenting=1);
-- fall-2026 B-Res P43 (1a0441cc): Presenter Index names Anand B. Karki (ordinal 3)
UPDATE author SET is_presenting=1 WHERE id='4b31b255-edf0-4951-9832-784bcfaf241a' AND is_presenting=0;
UPDATE author SET is_presenting=0 WHERE id='3b7e26fa-49a9-417f-a303-70442ba0e152' AND is_presenting=1 AND EXISTS (SELECT 1 FROM author b WHERE b.id='4b31b255-edf0-4951-9832-784bcfaf241a' AND b.is_presenting=1);
-- fall-2026 B-UG P4 (25ebbbfe): Presenter Index names Alice Liu (ordinal 5)
UPDATE author SET is_presenting=1 WHERE id='633f1c9e-498b-4327-b797-59160e58df8a' AND is_presenting=0;
UPDATE author SET is_presenting=0 WHERE id='51b586c9-7420-419e-96fb-3b9c9afe0093' AND is_presenting=1 AND EXISTS (SELECT 1 FROM author b WHERE b.id='633f1c9e-498b-4327-b797-59160e58df8a' AND b.is_presenting=1);
-- scan: fall-2022 GS P27 (b1beee21): link Robles (superscript 1) to the one printed affiliation, as GS P30 links Stacy
INSERT OR IGNORE INTO author_affiliation(author_id, affiliation_id) SELECT '5c3fd6f8-901b-466e-8dd3-28810fa0aedb', '5fd08f05-1f93-4844-b23b-227d6f1a0639' WHERE EXISTS (SELECT 1 FROM affiliation WHERE id='5fd08f05-1f93-4844-b23b-227d6f1a0639' AND abstract_id='b1beee21-589c-4280-9d04-c50bf3833b38');
-- scan: fall-2015 UP3 (88a4d6c0): "Del Mar" taken from the affiliation into the name
UPDATE author SET first_name='Daiyuan', last_name='Zhang' WHERE id='fb9293bc-54c0-482d-89c7-f1a3b7186710' AND first_name='Daiyuan Zhang' AND last_name='Del Mar';
-- scan: fall-2015 UP3 (88a4d6c0)
UPDATE affiliation SET institution='Del Mar College, Corpus Christi, TX' WHERE abstract_id='88a4d6c0-22ca-4a60-afd5-fb9f02e3b308' AND ordinal=1 AND institution='College, Corpus Christi, TX';
-- scan: spring-2017 U48 (7ea4b302): byline printed surname-first
UPDATE author SET first_name='Bryan T.', last_name='Burton' WHERE id='7fd3e056-78c3-4f07-8619-94f694b0a64a' AND first_name='Burton T.' AND last_name='Bryan';
-- scan: spring-2017 U48 (7ea4b302): byline printed surname-first
UPDATE author SET first_name='Steffanne M.', last_name='Mwanthi' WHERE id='9d076298-4b64-4557-bdd4-761b0176394d' AND first_name='Mwanthi' AND last_name='M.Steffanne';
-- scan: spring-2017 U48 (7ea4b302): byline printed surname-first
UPDATE author SET first_name='Allison M.', last_name='Wheeler' WHERE id='031b345d-1b7f-4d22-bb2f-4f43be5a8fbc' AND first_name='Wheeler M.' AND last_name='Allison';
-- scan: spring-2017 U48 (7ea4b302): byline printed surname-first
UPDATE author SET first_name='Nikita', last_name='Suri' WHERE id='b48d7e53-cb45-4e20-9b04-6c45ea24b42d' AND first_name='Suri' AND last_name='Nikita';
-- scan: spring-2017 U48 (7ea4b302): byline printed surname-first
UPDATE author SET first_name='Subhayu', last_name='Nayek' WHERE id='5c7b5765-782f-4be3-b4a6-ea15768d83a2' AND first_name='Nayek' AND last_name='Subhayu';
-- scan: spring-2017 U48 (7ea4b302): byline printed surname-first
UPDATE author SET first_name='Swapan', last_name='Bhuiyan' WHERE id='e147c40a-478c-4b66-89bf-de9e33c0bee3' AND first_name='Bhuiyan' AND last_name='Swapan';
-- scan: spring-2017 U48 (7ea4b302): byline printed surname-first
UPDATE author SET first_name='Lee E.', last_name='Hughes' WHERE id='dd1b12cd-64a0-45ab-82e5-42e9612ddf38' AND first_name='Hughes E.' AND last_name='Lee';
-- scan: fall-2022 CT 29 (debe9c7d): byline-ending period stored in the surname
UPDATE author SET first_name='D.A.', last_name='Garsin' WHERE id='d613d1c3-3ee0-4713-8a2d-c46cfcf6e602' AND first_name='DA.' AND last_name='Garsin.';
-- scan: fall-2022 GS P18 (5c67ca24): byline-ending period stored in the surname
UPDATE author SET first_name='J.', last_name='Seshu' WHERE id='09de76ef-5a69-406b-af2d-8c7dc836b6d4' AND first_name='J.' AND last_name='Seshu.';
-- scan: fall-2022 GS P3 (ee1fd54b): byline-ending period stored in the surname
UPDATE author SET first_name='Bryan W.', last_name='Davies' WHERE id='e24c889c-968d-4f67-b87b-0102a2307248' AND first_name='Bryan W.' AND last_name='Davies.';
-- scan: fall-2022 GS P40 (395e62d6): byline-ending period stored in the surname
UPDATE author SET first_name='Kathryn A.', last_name='Patras' WHERE id='4dc81514-98a2-4f50-b01f-43cc5cf6bb13' AND first_name='Kathryn A.' AND last_name='Patras.';
-- scan: fall-2022 UP 18 (1c257c9b): byline-ending period stored in the surname
UPDATE author SET first_name='Chris', last_name='Mares' WHERE id='15668ce4-ce27-435a-8192-1462dad58301' AND first_name='Chris' AND last_name='Mares.';
-- scan: fall-2015 SES5 (d56152b8): surname-first name, swapped
UPDATE author SET first_name='Aditi', last_name='Malu' WHERE id='1c0dbd71-f341-4861-870c-32a6d9c4c8a1' AND first_name='Malu' AND last_name='Aditi';
-- scan: spring-2015 G5 (29708ce9): surname-first name, swapped
UPDATE author SET first_name='Aditi', last_name='Malu' WHERE id='d671576b-8eda-4ef1-ad0d-f428da7f2d3f' AND first_name='Malu' AND last_name='Aditi';
-- scan: spring-2015 U10 (7fc85e7c): surname-first name, swapped
UPDATE author SET first_name='Prisca', last_name='Pungwe' WHERE id='d573b6c3-6d3a-4a69-bce8-940c03bfeb6c' AND first_name='Pungwe' AND last_name='Prisca';
-- scan: fall-2021 GP22 (47a98f9f): surname-first name, swapped
UPDATE author SET first_name='Ishanka', last_name='Hemachandra' WHERE id='28e00301-cf17-4040-b4a3-1a9005b7eaaa' AND first_name='Hemachandra' AND last_name='Ishanka';
-- scan: fall-2023 GP11 (00d7e9b7): surname-first name, swapped
UPDATE author SET first_name='Alyson', last_name='Zelaya' WHERE id='38984147-91ea-4b3e-8ba7-e1cd44f3c935' AND first_name='Zelaya' AND last_name='Alyson';
-- scan: spring-2018 GP3 (d444614c): surname-first name, swapped
UPDATE author SET first_name='Kumaraguruparan', last_name='Ramasamy' WHERE id='b6fb1edc-12ff-40e1-9cc9-d99223ebee8f' AND first_name='Ramasamy' AND last_name='Kumaraguruparan';
-- scan: spring-2021 U15 (af70d370): surname-first name, swapped
UPDATE author SET first_name='Camila', last_name='Carlos-Shanley' WHERE id='0fb18a68-da76-4d24-86d6-3a48865b989a' AND first_name='Carlos-Shanley' AND last_name='Camila';
-- scan: spring-2022 UG P25 (bfb25a79): surname-first name, swapped
UPDATE author SET first_name='Madhusudan', last_name='Choudhary' WHERE id='7cb92915-5468-4a71-8481-de026611c50c' AND first_name='Choudhary' AND last_name='Madhusudan';
-- scan: spring-2023 GP 04 (a15de2bc): surname-first name, swapped
UPDATE author SET first_name='Jorge', last_name='Cervantes' WHERE id='118339c4-6721-4de0-b656-44388b54ef61' AND first_name='Cervantes' AND last_name='Jorge';
-- scan: fall-2026 A-UG P8 (1364881e): surname-first name, swapped
UPDATE author SET first_name='Catherine', last_name='Ambrose' WHERE id='f0aed518-0ba3-4f62-a818-c7f31948a4c2' AND first_name='Ambrose' AND last_name='Catherine';
-- scan: fall-2010 10 (83a04b98): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Microbiology & Immunology, Texas Tech University Health Sciences Center, School of Medicine, Lubbock, TX, USA' WHERE abstract_id='83a04b98-0e2c-4e98-801c-0c04d61ca218' AND ordinal=1 AND institution='Department of Microbiology & Immunology';
-- scan: fall-2010 25 (adc4b1de): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Biological Sciences, Sam Houston State University, Huntsville, Texas 77341' WHERE abstract_id='adc4b1de-baa4-4db3-94e8-4940d069d1a7' AND ordinal=1 AND institution='Department of Biological Sciences';
-- scan: fall-2010 29 (36f9512e): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Biological Sciences, Sam Houston State University, Huntsville, Texas 77341.' WHERE abstract_id='36f9512e-ea1c-4222-9cb7-22a6a4153f8a' AND ordinal=1 AND institution='Department of Biological Sciences';
-- scan: fall-2014 OBW5 (c1132246): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Dept. of Molecular Biosciences, The University of Texas at Austin, Austin, TX' WHERE abstract_id='c1132246-f622-4335-81b4-f4c653aecb37' AND ordinal=1 AND institution='Dept. of Molecular Biosciences';
-- scan: fall-2014 OBW7 (f4f50e4d): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Biology, Texas Southern University' WHERE abstract_id='f4f50e4d-f4e5-4812-8fb7-cc666b8f7a94' AND ordinal=1 AND institution='Department of Biology';
-- scan: fall-2015 GP2 (03f18a6e): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Biological Sciences, Sam Houston State University, Huntsville, Texas 77341.' WHERE abstract_id='03f18a6e-3f40-4dd6-8f70-5d9f01a7a2e5' AND ordinal=1 AND institution='Department of Biological Sciences';
-- scan: fall-2015 GP22 (3dd7533a): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Dept of Biological Sciences, Florida International University, Miami, Florida 33199' WHERE abstract_id='3dd7533a-e33d-4c50-ad73-7a25d72358cb' AND ordinal=2 AND institution='Dept of Biological Sciences';
-- scan: fall-2015 GP22 (3dd7533a): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='School of Computing and Information Sciences, Florida International University, Miami, Florida 33199' WHERE abstract_id='3dd7533a-e33d-4c50-ad73-7a25d72358cb' AND ordinal=3 AND institution='School of Computing and Information Sciences';
-- scan: fall-2018 GP32 (8ceafc36): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Biological Sciences, Sam Houston State University, Huntsville, Texas 77341' WHERE abstract_id='8ceafc36-87f8-474d-afbb-c17d77c63c8e' AND ordinal=1 AND institution='Department of Biological Sciences';
-- scan: fall-2018 GP32 (8ceafc36): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Computer Science, Sam Houston State University, Huntsville, Texas 77341' WHERE abstract_id='8ceafc36-87f8-474d-afbb-c17d77c63c8e' AND ordinal=2 AND institution='Department of Computer Science Sam Houston State University, Huntsville, Texas 77341';
-- scan: fall-2022 GS P20 (2f3e044f): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Bioengineering, Rice University, Houston, TX' WHERE abstract_id='2f3e044f-2c3c-41e5-9015-1a5ae70d3af4' AND ordinal=1 AND institution='Department of Bioengineering';
-- scan: spring-2015 uncoded oral 9 Gold (III) (e1b386da): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Sciences, Sam Houston State University' WHERE abstract_id='e1b386da-ec99-4a44-8b2a-8ed2b3aa88bb' AND ordinal=1 AND institution='Sam Houston State University Department of Sciences';
-- scan: spring-2015 uncoded oral 9 Gold (III) (e1b386da): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Computer Science, Sam Houston State University' WHERE abstract_id='e1b386da-ec99-4a44-8b2a-8ed2b3aa88bb' AND ordinal=2 AND institution='Department of Computer Science';
-- scan: spring-2015 G1 (a654d619): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Molecular Biosciences, University of Texas at Austin' WHERE abstract_id='a654d619-537f-4f18-bd27-0f6a862d2a6a' AND ordinal=1 AND institution='Department of Molecular Biosciences';
-- scan: spring-2016 U1 (eb8854aa): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Biological Sciences, Sam Houston State University' WHERE abstract_id='eb8854aa-0e1c-48f9-8133-708e5f64895c' AND ordinal=1 AND institution='Department of Biological Sciences';
-- scan: spring-2016 U1 (eb8854aa): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Agricultural Sciences & Engineering Technology, Sam Houston State University' WHERE abstract_id='eb8854aa-0e1c-48f9-8133-708e5f64895c' AND ordinal=2 AND institution='Department of Agricultural Sciences & Engineering Technology';
-- scan: spring-2016 U10 (cde59c52): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Chemistry and Physics, Hardin-Simmons University, Abilene, Texas, USA' WHERE abstract_id='cde59c52-5589-46a6-a34a-7382fda09d21' AND ordinal=1 AND institution='Department of Chemistry and Physics';
-- scan: spring-2016 U10 (cde59c52): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Biology, Hardin-Simmons University, Abilene, Texas, USA' WHERE abstract_id='cde59c52-5589-46a6-a34a-7382fda09d21' AND ordinal=2 AND institution='Department of Biology Hardin-Simmons University, Abilene, Texas, USA';
-- scan: spring-2017 U9 (32006cb0): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Biology, Hardin-Simmons University, Abilene, TX, USA' WHERE abstract_id='32006cb0-36df-4d22-9542-8091c39185f4' AND ordinal=1 AND institution='Department of Biology';
-- scan: spring-2017 U9 (32006cb0): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Chemistry and Physics, Hardin-Simmons University, Abilene, TX, USA' WHERE abstract_id='32006cb0-36df-4d22-9542-8091c39185f4' AND ordinal=2 AND institution='Department of Chemistry and Physics Hardin-Simmons University, Abilene, TX, USA';
-- scan: spring-2018 uncoded oral 4 (REV)ised (71f35807): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Biological Sciences, Tarleton State University' WHERE abstract_id='71f35807-7670-4d9f-8c0a-998311e1b6c4' AND ordinal=1 AND institution='Department of Biological Sciences';
-- scan: spring-2018 UGP13 (bfe6d322): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Nutrition, University of the Incarnate Word, San Antonio, Texas' WHERE abstract_id='bfe6d322-4265-4aba-bdf6-12056bb4d479' AND ordinal=1 AND institution='Department of Nutrition';
-- scan: spring-2018 UGP24 (d1aa538b): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Biological Sciences, Sam Houston State University, Huntsville, Texas 77341' WHERE abstract_id='d1aa538b-056b-4fac-a6ba-b008ba8f25bb' AND ordinal=1 AND institution='Department of Biological Sciences';
-- scan: spring-2018 UGP31 (f02eae1f): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Biology, Hardin-Simmons University, Abilene, TX, USA' WHERE abstract_id='f02eae1f-6141-4414-90f4-57f6536ef2b5' AND ordinal=1 AND institution='Department of Biology';
-- scan: spring-2018 UGP31 (f02eae1f): department row lacks the institution the book prints once for all
UPDATE affiliation SET institution='Department of Chemistry and Physics, Hardin-Simmons University, Abilene, TX, USA' WHERE abstract_id='f02eae1f-6141-4414-90f4-57f6536ef2b5' AND ordinal=2 AND institution='Department of Chemistry and Physics Hardin-Simmons University, Abilene, TX, USA';
