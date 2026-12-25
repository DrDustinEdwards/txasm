// Prints what app/lib/data-access/constraints.ts generates: the migration SQL (drizzle/0061_check_triggers.sql is this,
// exactly), a later migration's triggers, or the queries that list existing rows that break a rule (docs/cutover.md).
//
//   npx tsx scripts/db-constraints.ts
//   npx tsx scripts/db-constraints.ts --planning    a later step's triggers, by its flag in LATER_STEPS
//   npx tsx scripts/db-constraints.ts --levels      the triggers in drizzle/0098_abstract_post_baccalaureate.sql
//   npx tsx scripts/db-constraints.ts --violations
import {
  LATER_STEPS,
  laterMigrationSql,
  migrationSql,
  violationQueries,
  widenedAbstractLevelsSql,
} from "../app/lib/data-access/constraints";

const flag = process.argv[2];
const step = LATER_STEPS.find((later) => later.flag === flag);

if (step) process.stdout.write(laterMigrationSql(step));
else if (flag === "--levels") process.stdout.write(widenedAbstractLevelsSql());
else if (flag === "--violations") process.stdout.write(`${violationQueries().join("\n\n")}\n`);
else if (flag) throw new Error(`Unknown option ${flag}.`);
else process.stdout.write(migrationSql());
