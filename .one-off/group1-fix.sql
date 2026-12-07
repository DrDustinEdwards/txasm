-- group1-fix.sql: repairs to the 2026-12-07 older-meetings load (review section A, group 1).
-- fall-2018, spring-2017, fall-2015, spring-2019, spring-2024. Ids beginning fix-g1- are rows this file inserts.
-- Every statement is guarded or keyed so that running the file twice changes nothing the second time.
-- fall-2018 GP23: title, body first paragraph, authors (24 junk rows -> 3), affiliation
UPDATE abstract SET title = substr(title, 1, instr(title, ' Tetiana Hutchison1') - 1) WHERE id='d1fd608f-9b19-4037-882b-2f5490f34083' AND instr(title, ' Tetiana Hutchison1') > 0;
UPDATE abstract SET body_text = 'The human T-cell leukemia virus type-1 (HTLV-1) infects and transforms CD4+ T-cells and causes adult T-cell leukemia/lymphoma (ATLL) – an aggressive lymphoproliferative malignancy that is often fatal. The HTLV-1 genome encodes several nonstructural/regulatory products (Tax, Rex, HBZ, p8<sup>I</sup>, p12<sup>I</sup>, p13<sup>II</sup>, p30<sup>II</sup>) within a highly conserved 3’ nucleotide sequence, known as <em>pX</em>. Although the roles of the major transactivator protein Tax and the regulator of mRNA-splicing, Rex, have been extensively studied, little is yet known about how the other pX factors contribute to viral pathogenesis. We recently demonstrated that the p30<sup>II</sup> protein interacts with the TIP60 acetyltransferase and cooperates with the viral oncoproteins, Tax and HBZ, by inducing the expression of p53-regulated pro-survival genes (Hutchison <em>et al</em> 2018, Virology 520:39-58; Romeo <em>et al</em> 2018, Virology 518:103-115). Further, we have shown that p30<sup>II</sup> inhibits oncogene-induced cytotoxicity by inducing the <em>Tp53-induced glycolysis and apoptosis regulator</em> (TIGAR) – a mitochondrial antioxidant effector that suppresses the accumulation of damaging reactive oxygen species (ROS). Using an infectious proviral clone of HTLV-1, ACH.wildtype or an ACH p30<sup>II</sup>-' || body_text WHERE id='d1fd608f-9b19-4037-882b-2f5490f34083' AND body_text LIKE 'defective mutant, we demonstrated%';
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-gp23-af1', 'd1fd608f-9b19-4037-882b-2f5490f34083', 1, 'Laboratory of Molecular Biology, Department of Biological Sciences and The Dedman College Center for Drug Discovery, Design & Delivery, Southern Methodist University, 6501 Airline Drive, 334-DLS, Dallas, TX 75275-0376. Tel: (214) 768-3864; Fax: (214) 768-3955; Email: rharrod@smu.edu');
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='d1fd608f-9b19-4037-882b-2f5490f34083' AND id NOT LIKE 'fix-g1-%');
DELETE FROM author WHERE abstract_id='d1fd608f-9b19-4037-882b-2f5490f34083' AND id NOT LIKE 'fix-g1-%';
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f18-gp23-au1', 'd1fd608f-9b19-4037-882b-2f5490f34083', 'Tetiana', 'Hutchison', 1, 1, 0, (SELECT created_at FROM abstract WHERE id='d1fd608f-9b19-4037-882b-2f5490f34083'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f18-gp23-au1', 'fix-g1-f18-gp23-af1';
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f18-gp23-au2', 'd1fd608f-9b19-4037-882b-2f5490f34083', 'Aditi', 'Malu', 2, 0, 0, (SELECT created_at FROM abstract WHERE id='d1fd608f-9b19-4037-882b-2f5490f34083'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f18-gp23-au2', 'fix-g1-f18-gp23-af1';
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f18-gp23-au3', 'd1fd608f-9b19-4037-882b-2f5490f34083', 'Robert', 'Harrod', 3, 0, 0, (SELECT created_at FROM abstract WHERE id='d1fd608f-9b19-4037-882b-2f5490f34083'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f18-gp23-au3', 'fix-g1-f18-gp23-af1';
-- fall-2018 oral 2 (Elmassry): title, six authors, five affiliations
UPDATE abstract SET title = 'Pseudomonas aeruginosa changes its carbon metabolism transcriptome in response to blood from trauma patients, which influences its virulence in-vitro' WHERE id='fa26821a-b29c-49ae-a015-235ff0f8215e' AND title LIKE 'Moamen Elmassry1%';
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='fa26821a-b29c-49ae-a015-235ff0f8215e')  AND affiliation_id NOT LIKE 'fix-g1-%';
DELETE FROM affiliation WHERE abstract_id='fa26821a-b29c-49ae-a015-235ff0f8215e' AND id NOT LIKE 'fix-g1-%';
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-elmassry-af1', 'fa26821a-b29c-49ae-a015-235ff0f8215e', 1, 'Department of Biological Sciences, TTU, Lubbock, TX');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-elmassry-af2', 'fa26821a-b29c-49ae-a015-235ff0f8215e', 2, 'Department of Immunology and Molecular Microbiology, TTUHSC, Lubbock, TX');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-elmassry-af3', 'fa26821a-b29c-49ae-a015-235ff0f8215e', 3, 'Department of Medical Education, TTUHSC');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-elmassry-af4', 'fa26821a-b29c-49ae-a015-235ff0f8215e', 4, 'Honors College, TTU');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-elmassry-af5', 'fa26821a-b29c-49ae-a015-235ff0f8215e', 5, 'Department of Surgery, TTUHSC');
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='fa26821a-b29c-49ae-a015-235ff0f8215e' AND id NOT LIKE 'fix-g1-%');
DELETE FROM author WHERE abstract_id='fa26821a-b29c-49ae-a015-235ff0f8215e' AND id NOT LIKE 'fix-g1-%';
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f18-elmassry-au1', 'fa26821a-b29c-49ae-a015-235ff0f8215e', 'Moamen', 'Elmassry', 1, 1, 0, (SELECT created_at FROM abstract WHERE id='fa26821a-b29c-49ae-a015-235ff0f8215e'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f18-elmassry-au1', 'fix-g1-f18-elmassry-af1';
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f18-elmassry-au2', 'fa26821a-b29c-49ae-a015-235ff0f8215e', 'Jane', 'Colmer-Hamood', 2, 0, 0, (SELECT created_at FROM abstract WHERE id='fa26821a-b29c-49ae-a015-235ff0f8215e'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f18-elmassry-au2', 'fix-g1-f18-elmassry-af2';
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f18-elmassry-au2', 'fix-g1-f18-elmassry-af3';
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f18-elmassry-au3', 'fa26821a-b29c-49ae-a015-235ff0f8215e', 'Michael', 'San Francisco', 3, 0, 0, (SELECT created_at FROM abstract WHERE id='fa26821a-b29c-49ae-a015-235ff0f8215e'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f18-elmassry-au3', 'fix-g1-f18-elmassry-af1';
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f18-elmassry-au3', 'fix-g1-f18-elmassry-af4';
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f18-elmassry-au4', 'fa26821a-b29c-49ae-a015-235ff0f8215e', 'John', 'Griswold', 4, 0, 0, (SELECT created_at FROM abstract WHERE id='fa26821a-b29c-49ae-a015-235ff0f8215e'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f18-elmassry-au4', 'fix-g1-f18-elmassry-af5';
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f18-elmassry-au5', 'fa26821a-b29c-49ae-a015-235ff0f8215e', 'Sharmila', 'Dissanaike', 5, 0, 0, (SELECT created_at FROM abstract WHERE id='fa26821a-b29c-49ae-a015-235ff0f8215e'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f18-elmassry-au5', 'fix-g1-f18-elmassry-af5';
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f18-elmassry-au6', 'fa26821a-b29c-49ae-a015-235ff0f8215e', 'Abdul', 'Hamood', 6, 0, 0, (SELECT created_at FROM abstract WHERE id='fa26821a-b29c-49ae-a015-235ff0f8215e'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f18-elmassry-au6', 'fix-g1-f18-elmassry-af2';
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f18-elmassry-au6', 'fix-g1-f18-elmassry-af5';
-- fall-2018 UP27: body ran on into the schedule and Elledge's award abstract
UPDATE abstract SET body_text = substr(body_text, 1, instr(body_text, ' 2:30-3:00pm Eugene and Millicent Goldschmidt') - 1) WHERE id='b11e1480-07a7-4613-ad1f-70d4f38564bf' AND instr(body_text, ' 2:30-3:00pm Eugene and Millicent Goldschmidt') > 0;
-- fall-2018 oral (HPV18 E6 / TIGAR): body ends with poster-session schedule text; title line-break hyphen
UPDATE abstract SET body_text = substr(body_text, 1, instr(body_text, ' 12:30-2:30pm Poster Session.') - 1) WHERE id='25b2fcec-1b95-4697-b32d-368884a39547' AND instr(body_text, ' 12:30-2:30pm Poster Session.') > 0;
UPDATE abstract SET title = replace(title, 'Tp53- induced', 'Tp53-induced') WHERE id='25b2fcec-1b95-4697-b32d-368884a39547' AND instr(title, 'Tp53- induced') > 0;
-- fall-2018 oral 6 (Whole Genome Sequencing of Microbes During Disasters): body ends with Saturday schedule text
UPDATE abstract SET body_text = substr(body_text, 1, instr(body_text, ' Saturday, November 10<sup>th</sup> 9:30-11:30am') - 1) WHERE id='7444505a-05d9-4014-bee9-544303aec372' AND instr(body_text, ' Saturday, November 10<sup>th</sup> 9:30-11:30am') > 0;
-- fall-2018 UP1: surname Alhaarbaf was in the title; author 1 was just 'A'
UPDATE abstract SET title = substr(title, 1, length(title) - length(' Alhaarbaf,')) WHERE id='6fbe31f7-a8d1-4664-8d23-6c241b329ea1' AND title LIKE '% Alhaarbaf,';
UPDATE author SET first_name='A', last_name='Alhaarbaf' WHERE abstract_id='6fbe31f7-a8d1-4664-8d23-6c241b329ea1' AND ordinal=1 AND first_name='' AND last_name='A';
-- fall-2018 GP16: affiliations were the start of the body
UPDATE abstract SET body_text = substr(body_text, instr(body_text, 'Our understanding of microbial diversity')) WHERE id='0bc061e2-1a96-44e6-b4c1-e126c538ff80' AND instr(body_text, 'Our understanding of microbial diversity') > 1;
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='0bc061e2-1a96-44e6-b4c1-e126c538ff80') AND affiliation_id NOT LIKE 'fix-g1-%';
DELETE FROM affiliation WHERE abstract_id='0bc061e2-1a96-44e6-b4c1-e126c538ff80' AND id NOT LIKE 'fix-g1-%';
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-gp16-af1', '0bc061e2-1a96-44e6-b4c1-e126c538ff80', 1, 'Dept. of Marine Sciences, University of Texas Austin');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-gp16-af2', '0bc061e2-1a96-44e6-b4c1-e126c538ff80', 2, 'Earth and Planetary Sciences University of California Berkeley');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-gp16-af3', '0bc061e2-1a96-44e6-b4c1-e126c538ff80', 3, 'State Key Laboratory of Biocontrol and Guangdong Key Laboratory of Plant Resources, School of Life Sciences, Sun Yat-Sen University, Guangzhou 510275, People’s Republic of China');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-gp16-af4', '0bc061e2-1a96-44e6-b4c1-e126c538ff80', 4, 'State Key Laboratory of Biogeology and Environmental Geology, China University of Geosciences, Wuhan 430074, People’s Republic of China');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-gp16-af5', '0bc061e2-1a96-44e6-b4c1-e126c538ff80', 5, 'Environmental Science, Policy and Management, University of California Berkeley, CA 94720');
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp16-af1' FROM author WHERE abstract_id='0bc061e2-1a96-44e6-b4c1-e126c538ff80' AND ordinal=1;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp16-af2' FROM author WHERE abstract_id='0bc061e2-1a96-44e6-b4c1-e126c538ff80' AND ordinal=2;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp16-af1' FROM author WHERE abstract_id='0bc061e2-1a96-44e6-b4c1-e126c538ff80' AND ordinal=3;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp16-af1' FROM author WHERE abstract_id='0bc061e2-1a96-44e6-b4c1-e126c538ff80' AND ordinal=4;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp16-af3' FROM author WHERE abstract_id='0bc061e2-1a96-44e6-b4c1-e126c538ff80' AND ordinal=5;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp16-af4' FROM author WHERE abstract_id='0bc061e2-1a96-44e6-b4c1-e126c538ff80' AND ordinal=6;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp16-af2' FROM author WHERE abstract_id='0bc061e2-1a96-44e6-b4c1-e126c538ff80' AND ordinal=7;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp16-af5' FROM author WHERE abstract_id='0bc061e2-1a96-44e6-b4c1-e126c538ff80' AND ordinal=7;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp16-af3' FROM author WHERE abstract_id='0bc061e2-1a96-44e6-b4c1-e126c538ff80' AND ordinal=8;
-- fall-2018 GP27: affiliations were the start of the body
UPDATE abstract SET body_text = substr(body_text, instr(body_text, 'Staphylococcus pseudintermedius is an important')) WHERE id='a69178d2-36f5-4eac-bb44-7982c6bef06f' AND instr(body_text, 'Staphylococcus pseudintermedius is an important') > 1;
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='a69178d2-36f5-4eac-bb44-7982c6bef06f') AND affiliation_id NOT LIKE 'fix-g1-%';
DELETE FROM affiliation WHERE abstract_id='a69178d2-36f5-4eac-bb44-7982c6bef06f' AND id NOT LIKE 'fix-g1-%';
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-gp27-af1', 'a69178d2-36f5-4eac-bb44-7982c6bef06f', 1, 'Department of Veterinary Pathobiology, College of Veterinary Medicine and Biomedical Sciences, Texas A&M University, College Station, TX, USA');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-gp27-af2', 'a69178d2-36f5-4eac-bb44-7982c6bef06f', 2, 'Texas A&M Institute for Genome Sciences and Society, College of Veterinary Medicine and Biomedical Sciences, Texas A&M University, College Station, TX, USA');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-gp27-af3', 'a69178d2-36f5-4eac-bb44-7982c6bef06f', 3, 'Department of Large Animal Clinical Sciences, College of Veterinary Medicine and Biomedical Sciences, Texas A&M University, College Station, Texas, USA');
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp27-af1' FROM author WHERE abstract_id='a69178d2-36f5-4eac-bb44-7982c6bef06f' AND ordinal=1;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp27-af1' FROM author WHERE abstract_id='a69178d2-36f5-4eac-bb44-7982c6bef06f' AND ordinal=2;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp27-af2' FROM author WHERE abstract_id='a69178d2-36f5-4eac-bb44-7982c6bef06f' AND ordinal=3;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp27-af3' FROM author WHERE abstract_id='a69178d2-36f5-4eac-bb44-7982c6bef06f' AND ordinal=4;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp27-af1' FROM author WHERE abstract_id='a69178d2-36f5-4eac-bb44-7982c6bef06f' AND ordinal=5;
-- fall-2018 GP22: affiliation was the start of the body
UPDATE abstract SET body_text = substr(body_text, instr(body_text, 'Microbiome communities have major effects')) WHERE id='7050ca75-ee09-44de-9571-ec431f186ad5' AND instr(body_text, 'Microbiome communities have major effects') > 1;
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='7050ca75-ee09-44de-9571-ec431f186ad5') AND affiliation_id NOT LIKE 'fix-g1-%';
DELETE FROM affiliation WHERE abstract_id='7050ca75-ee09-44de-9571-ec431f186ad5' AND id NOT LIKE 'fix-g1-%';
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-gp22-af1', '7050ca75-ee09-44de-9571-ec431f186ad5', 1, 'Department of Biological Sciences, Sam Houston State University');
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp22-af1' FROM author WHERE abstract_id='7050ca75-ee09-44de-9571-ec431f186ad5' AND ordinal=1;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp22-af1' FROM author WHERE abstract_id='7050ca75-ee09-44de-9571-ec431f186ad5' AND ordinal=2;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp22-af1' FROM author WHERE abstract_id='7050ca75-ee09-44de-9571-ec431f186ad5' AND ordinal=3;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp22-af1' FROM author WHERE abstract_id='7050ca75-ee09-44de-9571-ec431f186ad5' AND ordinal=4;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp22-af1' FROM author WHERE abstract_id='7050ca75-ee09-44de-9571-ec431f186ad5' AND ordinal=5;
-- fall-2018 oral 5 (Evolution of trimethoprim resistance): six numbered affiliations were the start of the body
UPDATE abstract SET body_text = substr(body_text, instr(body_text, 'Fitness landscapes of antibiotic targeted enzymes')) WHERE id='19016905-2b7d-44d7-813d-769f9368a736' AND instr(body_text, 'Fitness landscapes of antibiotic targeted enzymes') > 1;
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='19016905-2b7d-44d7-813d-769f9368a736') AND affiliation_id NOT LIKE 'fix-g1-%';
DELETE FROM affiliation WHERE abstract_id='19016905-2b7d-44d7-813d-769f9368a736' AND id NOT LIKE 'fix-g1-%';
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-tmp-af1', '19016905-2b7d-44d7-813d-769f9368a736', 1, 'Green Center for Systems Biology, University of Texas Southwestern Medical Center Dallas, TX, USA');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-tmp-af2', '19016905-2b7d-44d7-813d-769f9368a736', 2, 'University of Groningen, Groningen, Netherlands');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-tmp-af3', '19016905-2b7d-44d7-813d-769f9368a736', 3, 'Department of Internal Medicine, Dokuz Eylul University, Izmir, Turkey');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-tmp-af4', '19016905-2b7d-44d7-813d-769f9368a736', 4, 'Department of Biophysics, University of Texas Southwestern Medical Center Dallas, TX, USA');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-tmp-af5', '19016905-2b7d-44d7-813d-769f9368a736', 5, 'Faculty of Engineering and Natural Sciences, Sabanci University, Istanbul, Turkey');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-tmp-af6', '19016905-2b7d-44d7-813d-769f9368a736', 6, 'Department of Pharmacology, University of Texas Southwestern Medical Center, Dallas, Texas, United States of America');
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-tmp-af1' FROM author WHERE abstract_id='19016905-2b7d-44d7-813d-769f9368a736' AND ordinal=1;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-tmp-af1' FROM author WHERE abstract_id='19016905-2b7d-44d7-813d-769f9368a736' AND ordinal=2;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-tmp-af2' FROM author WHERE abstract_id='19016905-2b7d-44d7-813d-769f9368a736' AND ordinal=3;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-tmp-af5' FROM author WHERE abstract_id='19016905-2b7d-44d7-813d-769f9368a736' AND ordinal=3;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-tmp-af3' FROM author WHERE abstract_id='19016905-2b7d-44d7-813d-769f9368a736' AND ordinal=4;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-tmp-af1' FROM author WHERE abstract_id='19016905-2b7d-44d7-813d-769f9368a736' AND ordinal=5;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-tmp-af4' FROM author WHERE abstract_id='19016905-2b7d-44d7-813d-769f9368a736' AND ordinal=5;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-tmp-af5' FROM author WHERE abstract_id='19016905-2b7d-44d7-813d-769f9368a736' AND ordinal=6;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-tmp-af5' FROM author WHERE abstract_id='19016905-2b7d-44d7-813d-769f9368a736' AND ordinal=7;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-tmp-af1' FROM author WHERE abstract_id='19016905-2b7d-44d7-813d-769f9368a736' AND ordinal=8;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-tmp-af6' FROM author WHERE abstract_id='19016905-2b7d-44d7-813d-769f9368a736' AND ordinal=8;
-- fall-2018 GP8: drop-cap T landed at the end of the affiliation
UPDATE abstract SET body_text = 'T' || body_text WHERE id='f0d89680-0527-43ee-8a0e-4be02e1c7055' AND body_text LIKE 'he marine subsurface%';
UPDATE affiliation SET institution='Texas A&M University - Corpus Christi' WHERE abstract_id='f0d89680-0527-43ee-8a0e-4be02e1c7055' AND ordinal=1 AND institution='Texas A&M University - Corpus Christi T';
-- fall-2018 GP13: sixth author WooSuk Chang was merged into the affiliation
UPDATE affiliation SET institution='Department of Biology, University of Texas-Arlington, Arlington, Texas 76019' WHERE abstract_id='b05d7189-b126-40fe-bd01-3b96bea95512' AND ordinal=1 AND institution LIKE 'WooSuk Chang %';
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f18-gp13-au6', 'b05d7189-b126-40fe-bd01-3b96bea95512', 'WooSuk', 'Chang', 6, 0, 0, (SELECT created_at FROM abstract WHERE id='b05d7189-b126-40fe-bd01-3b96bea95512'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f18-gp13-au6', id FROM affiliation WHERE abstract_id='b05d7189-b126-40fe-bd01-3b96bea95512' AND ordinal=1;
-- fall-2018 GP26: author 6 was 'Sara Lawhon' / 'Affiliations:'
UPDATE author SET first_name='Sara', last_name='Lawhon' WHERE abstract_id='ef3b3f8b-e165-48bc-a32e-fb0dfdbb363b' AND ordinal=6 AND last_name='Affiliations:';
-- fall-2018 oral (Evaluation of Acquired Antibiotic Resistance in E. coli): lettered affiliations a/b/c split; correspondence line out of the body
UPDATE abstract SET body_text = substr(body_text, instr(body_text, 'The long-term response of microbial communities')) WHERE id='f7b3d961-1c6d-4116-afd3-88267048c4b4' AND instr(body_text, 'The long-term response of microbial communities') > 1;
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='f7b3d961-1c6d-4116-afd3-88267048c4b4') AND affiliation_id NOT LIKE 'fix-g1-%';
DELETE FROM affiliation WHERE abstract_id='f7b3d961-1c6d-4116-afd3-88267048c4b4' AND id NOT LIKE 'fix-g1-%';
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-fox-af1', 'f7b3d961-1c6d-4116-afd3-88267048c4b4', 1, 'Department of Biology & Biochemistry, University of Houston, Houston, TX, USA');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-fox-af2', 'f7b3d961-1c6d-4116-afd3-88267048c4b4', 2, 'NASA Ames Research Center, Moffett Field, CA, USA');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-fox-af3', 'f7b3d961-1c6d-4116-afd3-88267048c4b4', 3, 'NASA Lyndon B. Johnson Space Center, Houston, TX, USA');
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-fox-af1' FROM author WHERE abstract_id='f7b3d961-1c6d-4116-afd3-88267048c4b4' AND ordinal=1;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-fox-af2' FROM author WHERE abstract_id='f7b3d961-1c6d-4116-afd3-88267048c4b4' AND ordinal=2;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-fox-af1' FROM author WHERE abstract_id='f7b3d961-1c6d-4116-afd3-88267048c4b4' AND ordinal=3;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-fox-af1' FROM author WHERE abstract_id='f7b3d961-1c6d-4116-afd3-88267048c4b4' AND ordinal=4;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-fox-af3' FROM author WHERE abstract_id='f7b3d961-1c6d-4116-afd3-88267048c4b4' AND ordinal=5;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-fox-af3' FROM author WHERE abstract_id='f7b3d961-1c6d-4116-afd3-88267048c4b4' AND ordinal=6;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-fox-af3' FROM author WHERE abstract_id='f7b3d961-1c6d-4116-afd3-88267048c4b4' AND ordinal=7;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-fox-af1' FROM author WHERE abstract_id='f7b3d961-1c6d-4116-afd3-88267048c4b4' AND ordinal=8;
-- fall-2018 UP13: 'Jeffrey / W' -> Jeffrey W. Turner; affiliation was the start of the body
UPDATE author SET first_name='Jeffrey W.', last_name='Turner' WHERE abstract_id='84bcdfec-c43b-446a-a762-dd2b0d12d521' AND ordinal=4 AND last_name='W';
UPDATE abstract SET body_text = substr(body_text, instr(body_text, 'Little Bay in Rockport')) WHERE id='84bcdfec-c43b-446a-a762-dd2b0d12d521' AND instr(body_text, 'Little Bay in Rockport') > 1;
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='84bcdfec-c43b-446a-a762-dd2b0d12d521') AND affiliation_id NOT LIKE 'fix-g1-%';
DELETE FROM affiliation WHERE abstract_id='84bcdfec-c43b-446a-a762-dd2b0d12d521' AND id NOT LIKE 'fix-g1-%';
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-up13-af1', '84bcdfec-c43b-446a-a762-dd2b0d12d521', 1, 'Texas A&M University-Corpus Christi');
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-up13-af1' FROM author WHERE abstract_id='84bcdfec-c43b-446a-a762-dd2b0d12d521' AND ordinal=1;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-up13-af1' FROM author WHERE abstract_id='84bcdfec-c43b-446a-a762-dd2b0d12d521' AND ordinal=2;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-up13-af1' FROM author WHERE abstract_id='84bcdfec-c43b-446a-a762-dd2b0d12d521' AND ordinal=3;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-up13-af1' FROM author WHERE abstract_id='84bcdfec-c43b-446a-a762-dd2b0d12d521' AND ordinal=4;
-- fall-2018 UP15: 'hatherill' capitalised; affiliations were the start of the body
UPDATE author SET last_name='Hatherill' WHERE abstract_id='cdbfdf47-d858-443d-896d-43886696df4e' AND ordinal=2 AND last_name='hatherill';
UPDATE abstract SET body_text = substr(body_text, instr(body_text, '<em>Enterococcus faecalis</em> is a Gram-positive')) WHERE id='cdbfdf47-d858-443d-896d-43886696df4e' AND instr(body_text, '<em>Enterococcus faecalis</em> is a Gram-positive') > 1;
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='cdbfdf47-d858-443d-896d-43886696df4e') AND affiliation_id NOT LIKE 'fix-g1-%';
DELETE FROM affiliation WHERE abstract_id='cdbfdf47-d858-443d-896d-43886696df4e' AND id NOT LIKE 'fix-g1-%';
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-up15-af1', 'cdbfdf47-d858-443d-896d-43886696df4e', 1, 'Texas A&M University');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-up15-af2', 'cdbfdf47-d858-443d-896d-43886696df4e', 2, 'Del Mar College');
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-up15-af1' FROM author WHERE abstract_id='cdbfdf47-d858-443d-896d-43886696df4e' AND ordinal=1;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-up15-af2' FROM author WHERE abstract_id='cdbfdf47-d858-443d-896d-43886696df4e' AND ordinal=2;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-up15-af2' FROM author WHERE abstract_id='cdbfdf47-d858-443d-896d-43886696df4e' AND ordinal=3;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-up15-af1' FROM author WHERE abstract_id='cdbfdf47-d858-443d-896d-43886696df4e' AND ordinal=4;
-- fall-2018 GP level: GP posters with NULL level are graduate posters
UPDATE abstract SET level='graduate' WHERE edition_id='fb20308e-915d-4ddd-9b94-c516dca8f07f' AND code LIKE 'GP%' AND level IS NULL;
-- fall-2018 GP9: two affiliations merged into one row, no author linked
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='d3aec8af-11f9-46b7-b33d-d7695f2cd3a1') AND affiliation_id NOT LIKE 'fix-g1-%';
DELETE FROM affiliation WHERE abstract_id='d3aec8af-11f9-46b7-b33d-d7695f2cd3a1' AND id NOT LIKE 'fix-g1-%';
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-gp9-af1', 'd3aec8af-11f9-46b7-b33d-d7695f2cd3a1', 1, 'Department of Biology, University of Texas-Arlington, Arlington, TX');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-gp9-af2', 'd3aec8af-11f9-46b7-b33d-d7695f2cd3a1', 2, 'Korea Polar Research Institute, Incheon, Republic of Korea');
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp9-af1' FROM author WHERE abstract_id='d3aec8af-11f9-46b7-b33d-d7695f2cd3a1' AND ordinal=1;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp9-af2' FROM author WHERE abstract_id='d3aec8af-11f9-46b7-b33d-d7695f2cd3a1' AND ordinal=2;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-gp9-af1' FROM author WHERE abstract_id='d3aec8af-11f9-46b7-b33d-d7695f2cd3a1' AND ordinal=3;
-- fall-2018 GP3: author 2 'Marine / Science' -> D. Erdner; affiliation began mid-name with emails
UPDATE author SET first_name='D.', last_name='Erdner' WHERE abstract_id='4e7b74d7-c6f5-4afb-8f84-e9fe0a937cc1' AND ordinal=2 AND last_name='Science';
UPDATE affiliation SET institution='Marine Science Institute, The University of Texas at Austin, USA' WHERE abstract_id='4e7b74d7-c6f5-4afb-8f84-e9fe0a937cc1' AND ordinal=1 AND institution LIKE 'Institute, The University of Texas at Austin%';
-- fall-2018 GP1: affiliation 3 carried the footnote legend
UPDATE affiliation SET institution='California State University-Sacramento, College of Natural Sciences and Mathematics, Sacramento, CA 95819' WHERE abstract_id='34f4d43a-29fc-4d5f-9693-f5180473f5a6' AND ordinal=3 AND institution LIKE '%Presenting author';
-- fall-2018 GP33: names stored surname-as-first-name (book prints 'Zhou Y1, Prater AG1, Arias CA2,3,4, Shamoo Y1')
UPDATE author SET first_name='Y', last_name='Zhou' WHERE abstract_id='c1c7aa72-0a9e-4032-bece-d5503849a262' AND ordinal=1 AND first_name='Zhou';
UPDATE author SET first_name='AG', last_name='Prater' WHERE abstract_id='c1c7aa72-0a9e-4032-bece-d5503849a262' AND ordinal=2 AND first_name='Prater';
UPDATE author SET first_name='CA', last_name='Arias' WHERE abstract_id='c1c7aa72-0a9e-4032-bece-d5503849a262' AND ordinal=3 AND first_name='Arias';
UPDATE author SET first_name='Y', last_name='Shamoo' WHERE abstract_id='c1c7aa72-0a9e-4032-bece-d5503849a262' AND ordinal=4 AND first_name='Shamoo';
-- fall-2018 UP9: Daiyuan Zhang (superscript 1, Del Mar College) had no affiliation link
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT au.id, af.id FROM author au, affiliation af WHERE au.abstract_id='cc4ca4ab-2e61-435c-b510-9317df309535' AND au.ordinal=5 AND af.abstract_id='cc4ca4ab-2e61-435c-b510-9317df309535' AND af.ordinal=1;
-- fall-2018 UP16: authors 1-3 are superscript 1 (Biological Sciences), Rodrigues is 2 (Bioengineering)
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='ec21d6c7-622e-46e2-b359-5b2d01c297fa' AND ordinal=1) AND affiliation_id IN (SELECT id FROM affiliation WHERE abstract_id='ec21d6c7-622e-46e2-b359-5b2d01c297fa' AND ordinal=2);
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT au.id, af.id FROM author au, affiliation af WHERE au.abstract_id='ec21d6c7-622e-46e2-b359-5b2d01c297fa' AND au.ordinal=1 AND af.abstract_id='ec21d6c7-622e-46e2-b359-5b2d01c297fa' AND af.ordinal=1;
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='ec21d6c7-622e-46e2-b359-5b2d01c297fa' AND ordinal=2) AND affiliation_id IN (SELECT id FROM affiliation WHERE abstract_id='ec21d6c7-622e-46e2-b359-5b2d01c297fa' AND ordinal=2);
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT au.id, af.id FROM author au, affiliation af WHERE au.abstract_id='ec21d6c7-622e-46e2-b359-5b2d01c297fa' AND au.ordinal=2 AND af.abstract_id='ec21d6c7-622e-46e2-b359-5b2d01c297fa' AND af.ordinal=1;
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='ec21d6c7-622e-46e2-b359-5b2d01c297fa' AND ordinal=3) AND affiliation_id IN (SELECT id FROM affiliation WHERE abstract_id='ec21d6c7-622e-46e2-b359-5b2d01c297fa' AND ordinal=2);
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT au.id, af.id FROM author au, affiliation af WHERE au.abstract_id='ec21d6c7-622e-46e2-b359-5b2d01c297fa' AND au.ordinal=3 AND af.abstract_id='ec21d6c7-622e-46e2-b359-5b2d01c297fa' AND af.ordinal=1;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT au.id, af.id FROM author au, affiliation af WHERE au.abstract_id='ec21d6c7-622e-46e2-b359-5b2d01c297fa' AND au.ordinal=4 AND af.abstract_id='ec21d6c7-622e-46e2-b359-5b2d01c297fa' AND af.ordinal=2;
-- fall-2018 UP24: two unnumbered affiliations were the start of the body; book gives no author mapping, so every author is linked to both
UPDATE abstract SET body_text = substr(body_text, instr(body_text, 'Bacterial infection has been and persists')) WHERE id='a67b40fd-8536-4b3f-890e-f728ef14d5ff' AND instr(body_text, 'Bacterial infection has been and persists') > 1;
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='a67b40fd-8536-4b3f-890e-f728ef14d5ff') AND affiliation_id NOT LIKE 'fix-g1-%';
DELETE FROM affiliation WHERE abstract_id='a67b40fd-8536-4b3f-890e-f728ef14d5ff' AND id NOT LIKE 'fix-g1-%';
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-up24-af1', 'a67b40fd-8536-4b3f-890e-f728ef14d5ff', 1, 'National Natural Toxins Research Center, Texas A&M University-Kingsville, Kingsville, TX');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-up24-af2', 'a67b40fd-8536-4b3f-890e-f728ef14d5ff', 2, 'Department of Chemistry, Texas A&M University-Kingsville, MSC 161, Kingsville, TX');
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-up24-af1' FROM author WHERE abstract_id='a67b40fd-8536-4b3f-890e-f728ef14d5ff' AND ordinal=1;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-up24-af2' FROM author WHERE abstract_id='a67b40fd-8536-4b3f-890e-f728ef14d5ff' AND ordinal=1;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-up24-af1' FROM author WHERE abstract_id='a67b40fd-8536-4b3f-890e-f728ef14d5ff' AND ordinal=2;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-up24-af2' FROM author WHERE abstract_id='a67b40fd-8536-4b3f-890e-f728ef14d5ff' AND ordinal=2;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-up24-af1' FROM author WHERE abstract_id='a67b40fd-8536-4b3f-890e-f728ef14d5ff' AND ordinal=3;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-up24-af2' FROM author WHERE abstract_id='a67b40fd-8536-4b3f-890e-f728ef14d5ff' AND ordinal=3;
-- fall-2018 oral 5 (MOLECULAR CHARACTERIZATION OF FUNGI...): three unnumbered-line affiliations merged; mapping from superscripts 1,2,2,3,1
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='f19c345e-6f54-432e-97e2-489c75167973') AND affiliation_id NOT LIKE 'fix-g1-%';
DELETE FROM affiliation WHERE abstract_id='f19c345e-6f54-432e-97e2-489c75167973' AND id NOT LIKE 'fix-g1-%';
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-fungi-af1', 'f19c345e-6f54-432e-97e2-489c75167973', 1, 'Texas A&M University – Corpus Christi, Department of Life Sciences');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-fungi-af2', 'f19c345e-6f54-432e-97e2-489c75167973', 2, 'Japan Agency for Marine-Earth Science and Technology – Kochi Core Center');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-fungi-af3', 'f19c345e-6f54-432e-97e2-489c75167973', 3, 'University of Houston - Clear Lake');
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-fungi-af1' FROM author WHERE abstract_id='f19c345e-6f54-432e-97e2-489c75167973' AND ordinal=1;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-fungi-af2' FROM author WHERE abstract_id='f19c345e-6f54-432e-97e2-489c75167973' AND ordinal=2;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-fungi-af2' FROM author WHERE abstract_id='f19c345e-6f54-432e-97e2-489c75167973' AND ordinal=3;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-fungi-af3' FROM author WHERE abstract_id='f19c345e-6f54-432e-97e2-489c75167973' AND ordinal=4;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-fungi-af1' FROM author WHERE abstract_id='f19c345e-6f54-432e-97e2-489c75167973' AND ordinal=5;
-- fall-2018 oral 3 (Microbial symbiosis... termite): lettered affiliations a/b/c merged
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='5adc527c-8377-4e6d-aed4-a9946618c6b2') AND affiliation_id NOT LIKE 'fix-g1-%';
DELETE FROM affiliation WHERE abstract_id='5adc527c-8377-4e6d-aed4-a9946618c6b2' AND id NOT LIKE 'fix-g1-%';
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-termite-af1', '5adc527c-8377-4e6d-aed4-a9946618c6b2', 1, 'USDA Forest Service, Forest Products Laboratory, Madison, Wisconsin, USA');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-termite-af2', '5adc527c-8377-4e6d-aed4-a9946618c6b2', 2, 'University of Wisconsin-Madison, Department of Entomology, Madison, Wisconsin, USA');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-termite-af3', '5adc527c-8377-4e6d-aed4-a9946618c6b2', 3, 'Texas State University, Department of Biology, San Marcos, Texas, USA');
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-termite-af1' FROM author WHERE abstract_id='5adc527c-8377-4e6d-aed4-a9946618c6b2' AND ordinal=1;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-termite-af2' FROM author WHERE abstract_id='5adc527c-8377-4e6d-aed4-a9946618c6b2' AND ordinal=2;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-termite-af3' FROM author WHERE abstract_id='5adc527c-8377-4e6d-aed4-a9946618c6b2' AND ordinal=3;
-- fall-2018 oral 2 (Prediction and validation of host:pathogen PPI): numbered affiliations merged, no links
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='8a4972b6-b07d-4d0a-9317-d7597505fa9e') AND affiliation_id NOT LIKE 'fix-g1-%';
DELETE FROM affiliation WHERE abstract_id='8a4972b6-b07d-4d0a-9317-d7597505fa9e' AND id NOT LIKE 'fix-g1-%';
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-ppi-af1', '8a4972b6-b07d-4d0a-9317-d7597505fa9e', 1, 'Department of Biological and Health Sciences, Texas A&M University Kingsville, Kingsville, TX');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-ppi-af2', '8a4972b6-b07d-4d0a-9317-d7597505fa9e', 2, 'Department of Veterinary Pathobiology, Texas A&M University, College Station, TX');
INSERT OR IGNORE INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('fix-g1-f18-ppi-af3', '8a4972b6-b07d-4d0a-9317-d7597505fa9e', 3, 'Serologix LLC, Austin, TX');
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-ppi-af1' FROM author WHERE abstract_id='8a4972b6-b07d-4d0a-9317-d7597505fa9e' AND ordinal=1;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-ppi-af2' FROM author WHERE abstract_id='8a4972b6-b07d-4d0a-9317-d7597505fa9e' AND ordinal=2;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-ppi-af2' FROM author WHERE abstract_id='8a4972b6-b07d-4d0a-9317-d7597505fa9e' AND ordinal=3;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-ppi-af3' FROM author WHERE abstract_id='8a4972b6-b07d-4d0a-9317-d7597505fa9e' AND ordinal=4;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT id, 'fix-g1-f18-ppi-af2' FROM author WHERE abstract_id='8a4972b6-b07d-4d0a-9317-d7597505fa9e' AND ordinal=5;
-- fall-2018 oral 1 (surface epitopes, Lyme): 'Rogovskyy1#'; Batool and Waghela (superscript 1) unlinked
UPDATE author SET last_name='Rogovskyy' WHERE abstract_id='24976140-893f-4f6e-89a1-45a96371241a' AND ordinal=9 AND last_name='Rogovskyy1#';
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT au.id, af.id FROM author au, affiliation af WHERE au.abstract_id='24976140-893f-4f6e-89a1-45a96371241a' AND au.ordinal=1 AND af.abstract_id='24976140-893f-4f6e-89a1-45a96371241a' AND af.ordinal=1;
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT au.id, af.id FROM author au, affiliation af WHERE au.abstract_id='24976140-893f-4f6e-89a1-45a96371241a' AND au.ordinal=8 AND af.abstract_id='24976140-893f-4f6e-89a1-45a96371241a' AND af.ordinal=1;
-- fall-2018 oral 3 (Characterization of novel MBL-inhibitors): 'Joseph, M. Boll' split into two rows -> Joseph M. Boll
UPDATE author SET first_name='Joseph M.', last_name='Boll' WHERE id='a5f90fc6-b2bf-47df-8bb5-5e4a3b59b2e4' AND last_name='Joseph';
DELETE FROM author WHERE id='a77cfa62-ead0-4430-b825-4c47bdd9dbe1' AND abstract_id='b00fadee-f6f4-4a24-b00b-46c625dafe79';
-- spring-2017 U26: two authors were in the title
UPDATE abstract SET title = substr(title, 1, instr(title, ' Nevada King1,') - 1) WHERE id='01f87d10-70d5-4c81-a435-a6509db24271' AND instr(title, ' Nevada King1,') > 0;
UPDATE author SET ordinal=3, is_presenting=0 WHERE id='2b34ec76-f84e-4e39-9082-ef64a29cf4c6';
UPDATE author SET ordinal=4, is_presenting=0 WHERE id='1a20f434-cabb-45a3-9924-0049036792fb';
UPDATE author SET ordinal=5, is_presenting=0 WHERE id='a093eeee-d279-4eac-8c12-9122df38d7f2';
UPDATE author SET ordinal=6, is_presenting=0 WHERE id='1a41f1f8-8163-4ee3-af7c-e45335c0c4a2';
UPDATE author SET ordinal=7, is_presenting=0 WHERE id='d3028d92-d0c6-4212-bb54-a72fb690723d';
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-s17-u26-au1', '01f87d10-70d5-4c81-a435-a6509db24271', 'Nevada', 'King', 1, 1, 0, (SELECT created_at FROM abstract WHERE id='01f87d10-70d5-4c81-a435-a6509db24271'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-s17-u26-au1', id FROM affiliation WHERE abstract_id='01f87d10-70d5-4c81-a435-a6509db24271' AND ordinal=1;
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-s17-u26-au2', '01f87d10-70d5-4c81-a435-a6509db24271', 'Sara', 'Janssen', 2, 0, 0, (SELECT created_at FROM abstract WHERE id='01f87d10-70d5-4c81-a435-a6509db24271'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-s17-u26-au2', id FROM affiliation WHERE abstract_id='01f87d10-70d5-4c81-a435-a6509db24271' AND ordinal=2;
-- spring-2017 U46: three authors were in the title
UPDATE abstract SET title = substr(title, 1, instr(title, ' Paola Medina,') - 1) WHERE id='98f5429b-a76a-46c3-a526-20405bab9ba8' AND instr(title, ' Paola Medina,') > 0;
UPDATE author SET ordinal=4, is_presenting=0 WHERE id='89008e96-9812-4345-9576-ccc63c63592d';
UPDATE author SET ordinal=5, is_presenting=0 WHERE id='0c530c8e-dc2e-457f-891e-a1bc07d9cda1';
UPDATE author SET ordinal=6, is_presenting=0 WHERE id='e8f13231-6bc8-4f45-8aa5-f8408c276c0c';
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-s17-u46-au1', '98f5429b-a76a-46c3-a526-20405bab9ba8', 'Paola', 'Medina', 1, 1, 0, (SELECT created_at FROM abstract WHERE id='98f5429b-a76a-46c3-a526-20405bab9ba8'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-s17-u46-au1', id FROM affiliation WHERE abstract_id='98f5429b-a76a-46c3-a526-20405bab9ba8' AND ordinal=1;
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-s17-u46-au2', '98f5429b-a76a-46c3-a526-20405bab9ba8', 'Peter', 'Anghel', 2, 0, 0, (SELECT created_at FROM abstract WHERE id='98f5429b-a76a-46c3-a526-20405bab9ba8'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-s17-u46-au2', id FROM affiliation WHERE abstract_id='98f5429b-a76a-46c3-a526-20405bab9ba8' AND ordinal=1;
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-s17-u46-au3', '98f5429b-a76a-46c3-a526-20405bab9ba8', 'Sierra', 'Shepard', 3, 0, 0, (SELECT created_at FROM abstract WHERE id='98f5429b-a76a-46c3-a526-20405bab9ba8'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-s17-u46-au3', id FROM affiliation WHERE abstract_id='98f5429b-a76a-46c3-a526-20405bab9ba8' AND ordinal=1;
-- spring-2017 U32: private-use U+F6DA is Adobe 'registerserif', i.e. the registered sign after E-test
UPDATE abstract SET body_text = replace(body_text, char(63194), '®') WHERE id='a1661720-8fc0-40c2-be35-fec23fb80279' AND instr(body_text, char(63194)) > 0;
-- fall-2015 FPP4: title cut; authors polluted by the title's end
UPDATE abstract SET title = 'An amino-terminal signal peptide of Vfr protein negatively influences RopB-dependent SpeB expression and attenuates virulence in <em>Streptococcus pyogenes</em>.' WHERE id='b6805bff-32e7-4015-b677-a6f6602b2bf9' AND title LIKE '%influences RopB-';
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='b6805bff-32e7-4015-b677-a6f6602b2bf9' AND id NOT LIKE 'fix-g1-%');
DELETE FROM author WHERE abstract_id='b6805bff-32e7-4015-b677-a6f6602b2bf9' AND id NOT LIKE 'fix-g1-%';
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f15-fpp4-au1', 'b6805bff-32e7-4015-b677-a6f6602b2bf9', 'Hackwon', 'Do', 1, 1, 0, (SELECT created_at FROM abstract WHERE id='b6805bff-32e7-4015-b677-a6f6602b2bf9'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f15-fpp4-au1', id FROM affiliation WHERE abstract_id='b6805bff-32e7-4015-b677-a6f6602b2bf9' AND ordinal=1;
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f15-fpp4-au2', 'b6805bff-32e7-4015-b677-a6f6602b2bf9', 'Nishanth', 'Makthal', 2, 0, 0, (SELECT created_at FROM abstract WHERE id='b6805bff-32e7-4015-b677-a6f6602b2bf9'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f15-fpp4-au2', id FROM affiliation WHERE abstract_id='b6805bff-32e7-4015-b677-a6f6602b2bf9' AND ordinal=1;
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f15-fpp4-au3', 'b6805bff-32e7-4015-b677-a6f6602b2bf9', 'Maire', 'Gavagan', 3, 0, 0, (SELECT created_at FROM abstract WHERE id='b6805bff-32e7-4015-b677-a6f6602b2bf9'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f15-fpp4-au3', id FROM affiliation WHERE abstract_id='b6805bff-32e7-4015-b677-a6f6602b2bf9' AND ordinal=1;
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f15-fpp4-au4', 'b6805bff-32e7-4015-b677-a6f6602b2bf9', 'Muthiah', 'Kumaraswami', 4, 0, 0, (SELECT created_at FROM abstract WHERE id='b6805bff-32e7-4015-b677-a6f6602b2bf9'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f15-fpp4-au4', id FROM affiliation WHERE abstract_id='b6805bff-32e7-4015-b677-a6f6602b2bf9' AND ordinal=1;
-- fall-2015 SES6: 'p30 ll' -> p30 with superscript II
UPDATE abstract SET title = replace(title, 'p30 ll ', 'p30<sup>II</sup> ') WHERE id='3775c03a-9c3b-4021-8cd5-f52e789d6598' AND instr(title, 'p30 ll ') > 0;
-- fall-2015 FPP2: 6 rows for 3 people (Kay, M.; Leal, D.A.; Hwang, Y.)
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='171cc6f1-d1fd-4e67-a00c-2df95144d15c' AND id NOT LIKE 'fix-g1-%');
DELETE FROM author WHERE abstract_id='171cc6f1-d1fd-4e67-a00c-2df95144d15c' AND id NOT LIKE 'fix-g1-%';
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f15-fpp2-au1', '171cc6f1-d1fd-4e67-a00c-2df95144d15c', 'M.', 'Kay', 1, 1, 0, (SELECT created_at FROM abstract WHERE id='171cc6f1-d1fd-4e67-a00c-2df95144d15c'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f15-fpp2-au1', id FROM affiliation WHERE abstract_id='171cc6f1-d1fd-4e67-a00c-2df95144d15c' AND ordinal=1;
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f15-fpp2-au2', '171cc6f1-d1fd-4e67-a00c-2df95144d15c', 'D.A.', 'Leal', 2, 0, 0, (SELECT created_at FROM abstract WHERE id='171cc6f1-d1fd-4e67-a00c-2df95144d15c'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f15-fpp2-au2', id FROM affiliation WHERE abstract_id='171cc6f1-d1fd-4e67-a00c-2df95144d15c' AND ordinal=1;
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f15-fpp2-au3', '171cc6f1-d1fd-4e67-a00c-2df95144d15c', 'Y.', 'Hwang', 3, 0, 0, (SELECT created_at FROM abstract WHERE id='171cc6f1-d1fd-4e67-a00c-2df95144d15c'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f15-fpp2-au3', id FROM affiliation WHERE abstract_id='171cc6f1-d1fd-4e67-a00c-2df95144d15c' AND ordinal=1;
-- fall-2015 UP14: 8 rows for 4 people (Komorek, R.; Link, E.; McKelvey, J.; Pillai, S.D.)
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='f1a67372-3da1-48d4-a4ea-fb4edcc8ca90' AND id NOT LIKE 'fix-g1-%');
DELETE FROM author WHERE abstract_id='f1a67372-3da1-48d4-a4ea-fb4edcc8ca90' AND id NOT LIKE 'fix-g1-%';
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f15-up14-au1', 'f1a67372-3da1-48d4-a4ea-fb4edcc8ca90', 'R.', 'Komorek', 1, 1, 0, (SELECT created_at FROM abstract WHERE id='f1a67372-3da1-48d4-a4ea-fb4edcc8ca90'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f15-up14-au1', id FROM affiliation WHERE abstract_id='f1a67372-3da1-48d4-a4ea-fb4edcc8ca90' AND ordinal=1;
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f15-up14-au2', 'f1a67372-3da1-48d4-a4ea-fb4edcc8ca90', 'E.', 'Link', 2, 0, 0, (SELECT created_at FROM abstract WHERE id='f1a67372-3da1-48d4-a4ea-fb4edcc8ca90'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f15-up14-au2', id FROM affiliation WHERE abstract_id='f1a67372-3da1-48d4-a4ea-fb4edcc8ca90' AND ordinal=1;
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f15-up14-au3', 'f1a67372-3da1-48d4-a4ea-fb4edcc8ca90', 'J.', 'McKelvey', 3, 0, 0, (SELECT created_at FROM abstract WHERE id='f1a67372-3da1-48d4-a4ea-fb4edcc8ca90'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f15-up14-au3', id FROM affiliation WHERE abstract_id='f1a67372-3da1-48d4-a4ea-fb4edcc8ca90' AND ordinal=1;
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f15-up14-au4', 'f1a67372-3da1-48d4-a4ea-fb4edcc8ca90', 'S.D.', 'Pillai', 4, 0, 0, (SELECT created_at FROM abstract WHERE id='f1a67372-3da1-48d4-a4ea-fb4edcc8ca90'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f15-up14-au4', id FROM affiliation WHERE abstract_id='f1a67372-3da1-48d4-a4ea-fb4edcc8ca90' AND ordinal=1;
-- fall-2015 GP25, OBW5, UP17: Suresh D. Pillai stored as first 'Suresh D. Pillai' last 'National'; affiliation lost 'National'
UPDATE author SET first_name='Suresh D.', last_name='Pillai' WHERE abstract_id='49c1f996-0dd9-45b1-ba8c-10157eb2237a' AND ordinal=2 AND last_name='National';
UPDATE affiliation SET institution = 'National ' || institution WHERE abstract_id='49c1f996-0dd9-45b1-ba8c-10157eb2237a' AND ordinal=1 AND institution LIKE 'Center for Electron Beam Research%';
UPDATE author SET first_name='Suresh D.', last_name='Pillai' WHERE abstract_id='5d30534b-6905-4c66-b6fb-20b15a017be1' AND ordinal=2 AND last_name='National';
UPDATE affiliation SET institution = 'National ' || institution WHERE abstract_id='5d30534b-6905-4c66-b6fb-20b15a017be1' AND ordinal=1 AND institution LIKE 'Center for Electron Beam Research%';
UPDATE author SET first_name='Suresh D.', last_name='Pillai' WHERE abstract_id='26ea12a9-5ecf-4c19-a375-248d5e0fe4fc' AND ordinal=2 AND last_name='National';
UPDATE affiliation SET institution = 'National ' || institution WHERE abstract_id='26ea12a9-5ecf-4c19-a375-248d5e0fe4fc' AND ordinal=1 AND institution LIKE 'Center for Electron Beam Research%';
-- fall-2015 GP15: names reversed/split (Morra C., Roeth D., Kalkum M., Versalovic J.)
DELETE FROM author_affiliation WHERE author_id IN (SELECT id FROM author WHERE abstract_id='764d599a-6f00-416b-8478-115e7d3f3067' AND id NOT LIKE 'fix-g1-%');
DELETE FROM author WHERE abstract_id='764d599a-6f00-416b-8478-115e7d3f3067' AND id NOT LIKE 'fix-g1-%';
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f15-gp15-au1', '764d599a-6f00-416b-8478-115e7d3f3067', 'C.', 'Morra', 1, 1, 0, (SELECT created_at FROM abstract WHERE id='764d599a-6f00-416b-8478-115e7d3f3067'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f15-gp15-au1', id FROM affiliation WHERE abstract_id='764d599a-6f00-416b-8478-115e7d3f3067' AND ordinal=1;
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f15-gp15-au2', '764d599a-6f00-416b-8478-115e7d3f3067', 'D.', 'Roeth', 2, 0, 0, (SELECT created_at FROM abstract WHERE id='764d599a-6f00-416b-8478-115e7d3f3067'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f15-gp15-au2', id FROM affiliation WHERE abstract_id='764d599a-6f00-416b-8478-115e7d3f3067' AND ordinal=2;
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f15-gp15-au3', '764d599a-6f00-416b-8478-115e7d3f3067', 'M.', 'Kalkum', 3, 0, 0, (SELECT created_at FROM abstract WHERE id='764d599a-6f00-416b-8478-115e7d3f3067'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f15-gp15-au3', id FROM affiliation WHERE abstract_id='764d599a-6f00-416b-8478-115e7d3f3067' AND ordinal=3;
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-f15-gp15-au4', '764d599a-6f00-416b-8478-115e7d3f3067', 'J.', 'Versalovic', 4, 0, 0, (SELECT created_at FROM abstract WHERE id='764d599a-6f00-416b-8478-115e7d3f3067'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-f15-gp15-au4', id FROM affiliation WHERE abstract_id='764d599a-6f00-416b-8478-115e7d3f3067' AND ordinal=4;
-- spring-2019 U24: last author Daniel A. Gold was merged into the affiliation
UPDATE affiliation SET institution = 'Department of Biological Sciences, St. Edward’s University, Austin, TX' WHERE abstract_id='15c6c5ca-0889-4455-8a2c-9af3c1c5d8b0' AND ordinal=1 AND institution LIKE 'Daniel A. Gold. %';
INSERT OR IGNORE INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, is_corresponding, created_at) VALUES ('fix-g1-s19-u24-au6', '15c6c5ca-0889-4455-8a2c-9af3c1c5d8b0', 'Daniel A.', 'Gold', 6, 0, 0, (SELECT created_at FROM abstract WHERE id='15c6c5ca-0889-4455-8a2c-9af3c1c5d8b0'));
INSERT OR IGNORE INTO author_affiliation (author_id, affiliation_id) SELECT 'fix-g1-s19-u24-au6', id FROM affiliation WHERE abstract_id='15c6c5ca-0889-4455-8a2c-9af3c1c5d8b0' AND ordinal=1;
-- spring-2024 PP1: printed under Postdoctoral Poster Presentations
UPDATE abstract SET format='poster' WHERE id='460a5d9a-52de-48e8-8c19-371fb70c0f17' AND format='oral';
