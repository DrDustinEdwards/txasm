import { eq, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { DB } from "./core";

// Where a test meeting (docs/test-meeting.md) is kept out of a real record. A query that reads meetings adds
// `realMeeting`; one that reads a table carrying an edition id adds `inRealMeeting(column)`. Every list of meetings and
// every total that spans meetings goes through one of the two, so a new query has one place to look for the rule.

/** For a query FROM edition: only the real meetings. */
export const realMeeting: SQL = eq(schema.edition.isTest, false);

/** For a query over a table with an edition column: only rows that belong to a real meeting (a row with none is kept). */
export const inRealMeeting = (editionId: SQLWrapper): SQL =>
  sql`(${editionId} is null or ${editionId} not in (select id from edition where is_test = 1))`;

/** Whether one meeting is a test meeting. A meeting that does not exist is not (the caller's own read says so). */
export async function isTestMeeting(db: DB, editionId: string): Promise<boolean> {
  const [row] = await db
    .select({ isTest: schema.edition.isTest })
    .from(schema.edition)
    .where(eq(schema.edition.id, editionId));
  return row?.isTest ?? false;
}
