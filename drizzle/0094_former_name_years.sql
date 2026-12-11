-- contract: two former names from 0075 get the year they stopped, which only an update can give rows that exist.
UPDATE `institution_alias` SET `former_until` = 2013 WHERE `alias` = 'Texas State University-San Marcos';--> statement-breakpoint
UPDATE `institution_alias` SET `former_until` = 2013 WHERE `alias` = 'Texas A&M University Health Science Center';
