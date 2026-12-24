// Prints what app/lib/data-access/constraints.ts generates: the migration SQL (drizzle/0061_check_triggers.sql is this,
// exactly) or, with --violations, the queries that list existing rows that break a rule (docs/cutover.md).
//
//   npx tsx scripts/db-constraints.ts
//   npx tsx scripts/db-constraints.ts --later       drizzle/0067_people_check_triggers.sql
//   npx tsx scripts/db-constraints.ts --flows       drizzle/0073_flows_check_triggers.sql
//   npx tsx scripts/db-constraints.ts --change      drizzle/0080_entry_check_triggers.sql
//   npx tsx scripts/db-constraints.ts --refunds     drizzle/0082_refund_check_triggers.sql
//   npx tsx scripts/db-constraints.ts --held        drizzle/0084_held_check_triggers.sql
//   npx tsx scripts/db-constraints.ts --disputes    drizzle/0087_dispute_check_triggers.sql
//   npx tsx scripts/db-constraints.ts --test-meeting  the triggers at the end of drizzle/0090_test_meeting.sql
//   npx tsx scripts/db-constraints.ts --member-list  the triggers at the end of drizzle/0092_member_list.sql
//   npx tsx scripts/db-constraints.ts --spelling   the triggers at the end of drizzle/0094_member_list_spelling_added.sql
//   npx tsx scripts/db-constraints.ts --charts     the triggers at the end of drizzle/0095_archive_charts.sql
//   npx tsx scripts/db-constraints.ts --approvals  the triggers at the end of drizzle/0097_abstract_approvals.sql
//   npx tsx scripts/db-constraints.ts --levels      the triggers in drizzle/0098_abstract_post_baccalaureate.sql
//   npx tsx scripts/db-constraints.ts --rubrics    the triggers at the end of drizzle/0099_judging_rubrics.sql
//   npx tsx scripts/db-constraints.ts --planning   the triggers at the end of drizzle/0100_meeting_plan.sql
//   npx tsx scripts/db-constraints.ts --violations
import {
  laterMigrationSql,
  migrationSql,
  violationQueries,
  widenedAbstractLevelsSql,
} from "../app/lib/data-access/constraints";

const flag = (name: string) => process.argv.includes(name);

process.stdout.write(
  flag("--violations")
    ? `${violationQueries().join("\n\n")}\n`
    : flag("--later")
      ? laterMigrationSql()
      : flag("--flows")
        ? laterMigrationSql(1)
        : flag("--change")
          ? laterMigrationSql(2)
          : flag("--refunds")
            ? laterMigrationSql(3)
            : flag("--held")
              ? laterMigrationSql(4)
              : flag("--disputes")
                ? laterMigrationSql(5)
                : flag("--test-meeting")
                  ? laterMigrationSql(6)
                  : flag("--member-list")
                    ? laterMigrationSql(7)
                    : flag("--spelling")
                      ? laterMigrationSql(8)
                      : flag("--charts")
                        ? laterMigrationSql(9)
                        : flag("--approvals")
                          ? laterMigrationSql(10)
                          : flag("--levels")
                            ? widenedAbstractLevelsSql()
                            : flag("--rubrics")
                              ? laterMigrationSql(11)
                              : flag("--planning")
                                ? laterMigrationSql(12)
                                : migrationSql(),
);
