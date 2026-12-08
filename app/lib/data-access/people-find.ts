import { eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { DB } from "./core";

/** The person a merged person now is: itself when it was never merged. */
export async function topPersonId(db: DB, id: string): Promise<string> {
  let current = id;
  for (let hops = 0; hops < 20; hops += 1) {
    const [row] = await db
      .select({ mergedIntoId: schema.person.mergedIntoId })
      .from(schema.person)
      .where(eq(schema.person.id, current));
    if (!row?.mergedIntoId) break;
    current = row.mergedIntoId;
  }
  return current;
}

/** The person an address is on file for, or null. Nothing is guessed from a name. */
export async function personIdForEmail(db: DB, email: string): Promise<string | null> {
  const address = email.trim().toLowerCase();
  if (!address) return null;
  const [match] = await db
    .select({ personId: schema.personEmail.personId })
    .from(schema.personEmail)
    .where(eq(schema.personEmail.email, address));
  return match ? topPersonId(db, match.personId) : null;
}
