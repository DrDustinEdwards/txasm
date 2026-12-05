-- contract: Carrel holds scheduled posts and updates, so the site's empty scheduled_updates table and the stale cron row of the removed carrel-schedules job go; hand-run on Dustin's approval
DROP TABLE `scheduled_updates`;--> statement-breakpoint
DELETE FROM `cron_runs` WHERE `name` = 'carrel-schedules';
