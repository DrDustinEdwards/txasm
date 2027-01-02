-- contract: drops judge_score and judging_criterion, the single judging rubric that judging_item and judging_score replaced; no code reads or writes them; a person applies this one.
DROP TABLE `judge_score`;--> statement-breakpoint
DROP TABLE `judging_criterion`;