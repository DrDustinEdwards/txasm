import { eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "../../db/schema";
import type { DB } from "./core";
import { impliedEntries, type Money, summarize, type Summary } from "../registration-money";

// A registration's ledger (registration_entry): the one place money moves are written. Every write is a statement for
// the caller's batch, so an entry, the cached balance and the payment status always change together.

type Registration = typeof schema.registration.$inferSelect;
export type Entry = typeof schema.registrationEntry.$inferSelect;

/** What a caller says about an entry; the registration, meeting and currency come from the registration. */
export type EntryInput = Pick<
  typeof schema.registrationEntry.$inferInsert,
  "kind" | "amountCents"
> &
  Partial<
    Pick<
      typeof schema.registrationEntry.$inferInsert,
      | "method"
      | "paymentId"
      | "providerRef"
      | "note"
      | "fromText"
      | "toText"
      | "fromTotalCents"
      | "toTotalCents"
      | "actorId"
      | "actorRole"
      | "createdAt"
    >
  >;

/** A registration's entries, oldest first; none yet for one from before the ledger. */
export async function entriesOf(db: DB, registrationId: string): Promise<Entry[]> {
  const rows = await db
    .select()
    .from(schema.registrationEntry)
    .where(eq(schema.registrationEntry.registrationId, registrationId));
  return rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

/** What a registration's money amounts to: its entries, or what its payment status implies before it has any. */
export async function ledgerOf(db: DB, row: Registration): Promise<Money[]> {
  return row.balanceCents === null ? impliedEntries(row) : await entriesOf(db, row.id);
}

/** The money summary of one registration. */
export async function summaryOf(db: DB, row: Registration): Promise<Summary> {
  return summarize(await ledgerOf(db, row));
}

/** The summaries of a meeting's registrations in one read. */
export async function summariesForEdition(
  db: DB,
  editionId: string,
  rows: Registration[],
): Promise<Map<string, Summary>> {
  const entries = await db
    .select({
      registrationId: schema.registrationEntry.registrationId,
      kind: schema.registrationEntry.kind,
      amountCents: schema.registrationEntry.amountCents,
    })
    .from(schema.registrationEntry)
    .where(eq(schema.registrationEntry.editionId, editionId));
  const by = new Map<string, Money[]>();
  for (const entry of entries) {
    by.set(entry.registrationId, [...(by.get(entry.registrationId) ?? []), entry]);
  }
  return new Map(
    rows.map((row) => [
      row.id,
      summarize(row.balanceCents === null ? impliedEntries(row) : (by.get(row.id) ?? [])),
    ]),
  );
}

/**
 * The statements that add entries to a registration and bring its cached balance in line, for the caller's batch.
 * A registration from before the ledger first gets the entries its payment status implies, so the sum is right. An
 * entry with a provider reference is written once: the provider reporting a capture or refund twice changes nothing.
 */
export function entryWrites(
  db: DB,
  row: Pick<
    Registration,
    | "id"
    | "editionId"
    | "currency"
    | "totalCents"
    | "paymentStatus"
    | "paymentMethod"
    | "paymentRef"
    | "paidAt"
    | "createdAt"
    | "balanceCents"
  >,
  entries: EntryInput[],
): BatchItem<"sqlite">[] {
  const implied: EntryInput[] =
    row.balanceCents === null
      ? impliedEntries(row).map((m) => ({
          ...m,
          ...(m.kind === "payment"
            ? {
                method: row.paymentMethod,
                providerRef: row.paymentRef,
                createdAt: row.paidAt ?? row.createdAt,
              }
            : { createdAt: row.createdAt }),
          note: "Written from the registration's payment status",
        }))
      : [];
  return [
    ...[...implied, ...entries].map((entry) =>
      db
        .insert(schema.registrationEntry)
        .values({
          ...entry,
          registrationId: row.id,
          editionId: row.editionId,
          currency: row.currency,
        })
        .onConflictDoNothing(),
    ),
    db
      .update(schema.registration)
      .set({
        balanceCents: sql`(SELECT coalesce(sum(e.amount_cents), 0) FROM registration_entry e WHERE e.registration_id = ${row.id})`,
      })
      .where(eq(schema.registration.id, row.id)),
  ];
}
