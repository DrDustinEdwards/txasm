-- contract: drops review_score and rubric_criterion, which nothing can write a score to (the review form sends none); a person applies this one after a backup.
DROP TABLE `review_score`;--> statement-breakpoint
DROP TABLE `rubric_criterion`;