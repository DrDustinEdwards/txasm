import { getTableColumns, type SQL, sql } from "drizzle-orm";
import type { SQLiteTableWithColumns } from "drizzle-orm/sqlite-core";
import type { DB } from "./core";

/**
 * Inserts these rows, each only where `exists` finds nothing, as one statement: two people pressing at once, or a double
 * click, leave one set of rows and not two. In `exists` a row's own field is `json_extract(value, '$.field')`. The rows
 * travel as one JSON parameter, so a long list stays inside D1's limit of 100. Returns the new rows' ids.
 */
export function insertUnless<
  // oxlint-disable-next-line typescript/no-explicit-any
  T extends SQLiteTableWithColumns<any>,
>(db: DB, table: T, rows: readonly Record<string, unknown>[], exists: SQL) {
  const now = Date.now();
  const full = rows.map((row) => ({
    ...row,
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
  }));
  // The paths are this schema's own, never input, in the order Drizzle names a table's columns.
  const values = sql.raw(
    Object.keys(getTableColumns(table))
      .map((key) => `json_extract(value, '$.${key}')`)
      .join(", "),
  );
  return db
    .insert(table)
    .select(
      sql`select ${values} from json_each(${JSON.stringify(full)}) where not exists (${exists})`,
    )
    .returning({ id: table.id });
}
