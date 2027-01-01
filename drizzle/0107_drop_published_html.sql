-- contract: drops abstract_book.published_html, which nothing writes or reads; a person applies this one.
ALTER TABLE `abstract_book` DROP COLUMN `published_html`;