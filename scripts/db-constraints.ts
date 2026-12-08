// Prints what app/lib/data-access/constraints.ts generates: the migration SQL (drizzle/0061_check_triggers.sql is this,
// exactly) or, with --violations, the queries that list existing rows that break a rule (docs/cutover.md).
//
//   npx tsx scripts/db-constraints.ts
//   npx tsx scripts/db-constraints.ts --violations
import { migrationSql, violationQueries } from "../app/lib/data-access/constraints";

process.stdout.write(
  process.argv.includes("--violations") ? `${violationQueries().join("\n\n")}\n` : migrationSql(),
);
