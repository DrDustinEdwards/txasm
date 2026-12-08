-- Abstract search: a plain-text copy of each abstract (tags stripped) and an FTS5 index over it. abstract_search is
-- the content table and abstract_fts an external-content FTS5 table over it, so d1-dump restores it by rebuilding the
-- index from this table. Triggers keep both current when an abstract, its authors, its affiliations or its topic change.
-- Rows for existing abstracts are written by the next migration.
CREATE TABLE `abstract_search` (
	`id` integer PRIMARY KEY NOT NULL,
	`abstract_id` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`topic` text NOT NULL,
	`authors` text NOT NULL,
	`institutions` text NOT NULL,
	FOREIGN KEY (`abstract_id`) REFERENCES `abstract`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_abstract_search_abstract` ON `abstract_search` (`abstract_id`);
--> statement-breakpoint
CREATE VIRTUAL TABLE `abstract_fts` USING fts5(title, body, topic, authors, institutions, content='abstract_search', content_rowid='id', tokenize='unicode61 remove_diacritics 2', prefix='2 3');
--> statement-breakpoint
CREATE VIEW `abstract_search_source` AS
SELECT
	a.id AS abstract_id,
	replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(a.title, '<em>', ''), '</em>', ''), '<sup>', ''), '</sup>', ''), '<sub>', ''), '</sub>', ''), '<i>', ''), '</i>', ''), '<b>', ''), '</b>', ''), '<strong>', ''), '</strong>', ''), '<br>', ' '), '<br/>', ' '), '<br />', ' '), '<p>', ' '), '</p>', ' '), '&nbsp;', ' '), '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&amp;', '&') AS title,
	trim(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(coalesce(a.body_text, ''), '<em>', ''), '</em>', ''), '<sup>', ''), '</sup>', ''), '<sub>', ''), '</sub>', ''), '<i>', ''), '</i>', ''), '<b>', ''), '</b>', ''), '<strong>', ''), '</strong>', ''), '<br>', ' '), '<br/>', ' '), '<br />', ' '), '<p>', ' '), '</p>', ' '), '&nbsp;', ' '), '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&amp;', '&') || ' ' || replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(coalesce(a.background, ''), '<em>', ''), '</em>', ''), '<sup>', ''), '</sup>', ''), '<sub>', ''), '</sub>', ''), '<i>', ''), '</i>', ''), '<b>', ''), '</b>', ''), '<strong>', ''), '</strong>', ''), '<br>', ' '), '<br/>', ' '), '<br />', ' '), '<p>', ' '), '</p>', ' '), '&nbsp;', ' '), '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&amp;', '&') || ' ' || replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(coalesce(a.methods, ''), '<em>', ''), '</em>', ''), '<sup>', ''), '</sup>', ''), '<sub>', ''), '</sub>', ''), '<i>', ''), '</i>', ''), '<b>', ''), '</b>', ''), '<strong>', ''), '</strong>', ''), '<br>', ' '), '<br/>', ' '), '<br />', ' '), '<p>', ' '), '</p>', ' '), '&nbsp;', ' '), '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&amp;', '&') || ' ' || replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(coalesce(a.results, ''), '<em>', ''), '</em>', ''), '<sup>', ''), '</sup>', ''), '<sub>', ''), '</sub>', ''), '<i>', ''), '</i>', ''), '<b>', ''), '</b>', ''), '<strong>', ''), '</strong>', ''), '<br>', ' '), '<br/>', ' '), '<br />', ' '), '<p>', ' '), '</p>', ' '), '&nbsp;', ' '), '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&amp;', '&') || ' ' || replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(coalesce(a.conclusions, ''), '<em>', ''), '</em>', ''), '<sup>', ''), '</sup>', ''), '<sub>', ''), '</sub>', ''), '<i>', ''), '</i>', ''), '<b>', ''), '</b>', ''), '<strong>', ''), '</strong>', ''), '<br>', ' '), '<br/>', ' '), '<br />', ' '), '<p>', ' '), '</p>', ' '), '&nbsp;', ' '), '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&amp;', '&')) AS body,
	coalesce(c.name, '') AS topic,
	coalesce((SELECT group_concat(au.first_name || ' ' || au.last_name, ' ') FROM author au WHERE au.abstract_id = a.id), '') AS authors,
	coalesce((SELECT group_concat(af.institution || ' ' || coalesce(af.department, '') || ' ' || coalesce(af.city, '') || ' ' || coalesce(af.country, ''), ' ') FROM affiliation af WHERE af.abstract_id = a.id), '') AS institutions
FROM abstract a
LEFT JOIN abstract_category c ON c.id = a.category_id;
--> statement-breakpoint
CREATE TRIGGER abstract_search_ai AFTER INSERT ON abstract_search BEGIN
	INSERT INTO abstract_fts (rowid, title, body, topic, authors, institutions) VALUES (new.id, new.title, new.body, new.topic, new.authors, new.institutions);
END;
--> statement-breakpoint
CREATE TRIGGER abstract_search_ad AFTER DELETE ON abstract_search BEGIN
	INSERT INTO abstract_fts (abstract_fts, rowid, title, body, topic, authors, institutions) VALUES ('delete', old.id, old.title, old.body, old.topic, old.authors, old.institutions);
END;
--> statement-breakpoint
CREATE TRIGGER abstract_search_au AFTER UPDATE ON abstract_search BEGIN
	INSERT INTO abstract_fts (abstract_fts, rowid, title, body, topic, authors, institutions) VALUES ('delete', old.id, old.title, old.body, old.topic, old.authors, old.institutions);
	INSERT INTO abstract_fts (rowid, title, body, topic, authors, institutions) VALUES (new.id, new.title, new.body, new.topic, new.authors, new.institutions);
END;
--> statement-breakpoint
CREATE TRIGGER abstract_search_abstract_ai AFTER INSERT ON abstract BEGIN
	INSERT INTO abstract_search (abstract_id, title, body, topic, authors, institutions)
	SELECT abstract_id, title, body, topic, authors, institutions FROM abstract_search_source WHERE abstract_id = new.id
	ON CONFLICT (abstract_id) DO UPDATE SET title = excluded.title, body = excluded.body, topic = excluded.topic, authors = excluded.authors, institutions = excluded.institutions;
END;
--> statement-breakpoint
CREATE TRIGGER abstract_search_abstract_au AFTER UPDATE OF title, body_text, background, methods, results, conclusions, category_id ON abstract BEGIN
	INSERT INTO abstract_search (abstract_id, title, body, topic, authors, institutions)
	SELECT abstract_id, title, body, topic, authors, institutions FROM abstract_search_source WHERE abstract_id = new.id
	ON CONFLICT (abstract_id) DO UPDATE SET title = excluded.title, body = excluded.body, topic = excluded.topic, authors = excluded.authors, institutions = excluded.institutions;
END;
--> statement-breakpoint
CREATE TRIGGER abstract_search_author_ai AFTER INSERT ON author BEGIN
	INSERT INTO abstract_search (abstract_id, title, body, topic, authors, institutions)
	SELECT abstract_id, title, body, topic, authors, institutions FROM abstract_search_source WHERE abstract_id = new.abstract_id
	ON CONFLICT (abstract_id) DO UPDATE SET title = excluded.title, body = excluded.body, topic = excluded.topic, authors = excluded.authors, institutions = excluded.institutions;
END;
--> statement-breakpoint
CREATE TRIGGER abstract_search_author_au AFTER UPDATE OF first_name, last_name, abstract_id ON author BEGIN
	INSERT INTO abstract_search (abstract_id, title, body, topic, authors, institutions)
	SELECT abstract_id, title, body, topic, authors, institutions FROM abstract_search_source WHERE abstract_id = new.abstract_id
	ON CONFLICT (abstract_id) DO UPDATE SET title = excluded.title, body = excluded.body, topic = excluded.topic, authors = excluded.authors, institutions = excluded.institutions;
END;
--> statement-breakpoint
CREATE TRIGGER abstract_search_author_ad AFTER DELETE ON author BEGIN
	INSERT INTO abstract_search (abstract_id, title, body, topic, authors, institutions)
	SELECT abstract_id, title, body, topic, authors, institutions FROM abstract_search_source WHERE abstract_id = old.abstract_id
	ON CONFLICT (abstract_id) DO UPDATE SET title = excluded.title, body = excluded.body, topic = excluded.topic, authors = excluded.authors, institutions = excluded.institutions;
END;
--> statement-breakpoint
CREATE TRIGGER abstract_search_affiliation_ai AFTER INSERT ON affiliation BEGIN
	INSERT INTO abstract_search (abstract_id, title, body, topic, authors, institutions)
	SELECT abstract_id, title, body, topic, authors, institutions FROM abstract_search_source WHERE abstract_id = new.abstract_id
	ON CONFLICT (abstract_id) DO UPDATE SET title = excluded.title, body = excluded.body, topic = excluded.topic, authors = excluded.authors, institutions = excluded.institutions;
END;
--> statement-breakpoint
CREATE TRIGGER abstract_search_affiliation_au AFTER UPDATE OF institution, department, city, country, abstract_id ON affiliation BEGIN
	INSERT INTO abstract_search (abstract_id, title, body, topic, authors, institutions)
	SELECT abstract_id, title, body, topic, authors, institutions FROM abstract_search_source WHERE abstract_id = new.abstract_id
	ON CONFLICT (abstract_id) DO UPDATE SET title = excluded.title, body = excluded.body, topic = excluded.topic, authors = excluded.authors, institutions = excluded.institutions;
END;
--> statement-breakpoint
CREATE TRIGGER abstract_search_affiliation_ad AFTER DELETE ON affiliation BEGIN
	INSERT INTO abstract_search (abstract_id, title, body, topic, authors, institutions)
	SELECT abstract_id, title, body, topic, authors, institutions FROM abstract_search_source WHERE abstract_id = old.abstract_id
	ON CONFLICT (abstract_id) DO UPDATE SET title = excluded.title, body = excluded.body, topic = excluded.topic, authors = excluded.authors, institutions = excluded.institutions;
END;
--> statement-breakpoint
CREATE TRIGGER abstract_search_category_au AFTER UPDATE OF name ON abstract_category BEGIN
	INSERT INTO abstract_search (abstract_id, title, body, topic, authors, institutions)
	SELECT abstract_id, title, body, topic, authors, institutions FROM abstract_search_source WHERE abstract_id IN (SELECT id FROM abstract WHERE category_id = new.id)
	ON CONFLICT (abstract_id) DO UPDATE SET title = excluded.title, body = excluded.body, topic = excluded.topic, authors = excluded.authors, institutions = excluded.institutions;
END;
