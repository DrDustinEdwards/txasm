import { and, eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "../../db/schema";
import { type DB, ValidationError } from "./core";
import { runBatch } from "@dustinedwards/site-runtime/d1";
import { refusedByBatch } from "./registration-pricing";
import {
  impliedEntries,
  type Money,
  REFUND_WAIVER_NOTE,
  summarize,
  type Summary,
} from "../registration-money";

// A registration's ledger (registration_entry): the one place money moves are written. Every write is a statement for
// the caller's batch, so an entry, the cached balance and the payment status always change together.

type Registration = typeof schema.registration.$inferSelect;
type Entry = typeof schema.registrationEntry.$inferSelect;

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
async function entriesOf(db: DB, registrationId: string): Promise<Entry[]> {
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
  const values = (entry: EntryInput) => ({
    ...entry,
    registrationId: row.id,
    editionId: row.editionId,
    currency: row.currency,
  });
  return [
    // The entries a legacy row implies are written only while the row still has no balance cached, decided in SQL at the
    // moment the batch runs: two writers that both read the row as legacy write them once between them, and so does a
    // backfill running alongside.
    ...implied.map((entry) =>
      db
        .insert(schema.registrationEntry)
        .select(
          db
            .select({
              id: sql<string>`lower(hex(randomblob(16)))`.as("id"),
              registrationId: sql<string>`${row.id}`.as("registration_id"),
              editionId: sql<string>`${row.editionId}`.as("edition_id"),
              kind: sql<string>`${entry.kind}`.as("kind"),
              amountCents: sql<number>`${entry.amountCents}`.as("amount_cents"),
              currency: sql<string>`${row.currency}`.as("currency"),
              method: sql<string | null>`${entry.method ?? null}`.as("method"),
              paymentId: sql<string | null>`NULL`.as("payment_id"),
              providerRef: sql<string | null>`${entry.providerRef ?? null}`.as("provider_ref"),
              note: sql<string | null>`${entry.note ?? null}`.as("note"),
              fromText: sql<string | null>`NULL`.as("from_text"),
              toText: sql<string | null>`NULL`.as("to_text"),
              fromTotalCents: sql<number | null>`NULL`.as("from_total_cents"),
              toTotalCents: sql<number | null>`NULL`.as("to_total_cents"),
              actorId: sql<string | null>`NULL`.as("actor_id"),
              actorRole: sql<string | null>`NULL`.as("actor_role"),
              createdAt: sql<number>`${(entry.createdAt ?? new Date()).getTime()}`.as("created_at"),
            })
            .from(schema.registration)
            .where(
              and(
                eq(schema.registration.id, row.id),
                sql`${schema.registration.balanceCents} IS NULL`,
                // Nor when a backfill running alongside has already written this kind of entry for it.
                sql`NOT EXISTS (SELECT 1 FROM registration_entry e WHERE e.registration_id = ${row.id} AND e.kind = ${entry.kind})`,
              ),
            ),
        )
        .onConflictDoNothing(),
    ),
    ...entries.map((entry) =>
      db.insert(schema.registrationEntry).values(values(entry)).onConflictDoNothing(),
    ),
    db
      .update(schema.registration)
      .set({
        balanceCents: sql`(SELECT coalesce(sum(e.amount_cents), 0) FROM registration_entry e WHERE e.registration_id = ${row.id})`,
      })
      .where(eq(schema.registration.id, row.id)),
  ];
}

/**
 * The statements that update a registration only if no one else has since the caller read it, for a batch: the update
 * runs on the row's updated_at as read, and the second statement sets the status to null (the column refuses it, so D1
 * rolls the whole batch back) when the row no longer carries the stamp this write gave it. Put them first in the batch.
 */
export function guardedUpdate(
  db: DB,
  row: Pick<Registration, "id" | "updatedAt" | "revision">,
  patch: Partial<typeof schema.registration.$inferInsert>,
): BatchItem<"sqlite">[] {
  // A value no other write can share, so the check below cannot be fooled by two writes in one millisecond.
  const revision = crypto.randomUUID();
  return [
    db
      .update(schema.registration)
      .set({ ...patch, revision, updatedAt: new Date() })
      .where(
        and(
          eq(schema.registration.id, row.id),
          eq(schema.registration.updatedAt, row.updatedAt),
          eq(schema.registration.revision, row.revision),
        ),
      ),
    db
      .update(schema.registration)
      .set({ status: sql`NULL` })
      .where(
        and(
          eq(schema.registration.id, row.id),
          sql`${schema.registration.revision} != ${revision}`,
        ),
      ),
  ];
}

export const CHANGED_MEANWHILE =
  "This registration changed while you were saving. Look at it again and repeat the change.";

/** Runs a batch that starts with guardedUpdate; a registration written to meanwhile refuses it, and nothing is saved. */
export async function runGuarded(db: DB, statements: BatchItem<"sqlite">[]) {
  try {
    await runBatch(db, statements);
  } catch (error) {
    if (refusedByBatch(error)) throw new ValidationError(CHANGED_MEANWHILE);
    throw error;
  }
}

/**
 * The entries that take recorded payments, their refunds, and what was kept or forgiven of them back out of a ledger, so
 * the price is owed again and no more. A payment's reversal names it, so it no longer counts as money behind the
 * registration; a refund's does not, so the provider's refund stays assigned.
 */
export function paymentReversals(
  ledger: Money[],
  note: string,
  by: Pick<EntryInput, "actorId" | "actorRole">,
): EntryInput[] {
  const taken = new Map<string | null, number>();
  for (const e of ledger.filter((entry) => entry.kind === "payment")) {
    const paymentId = e.paymentId ?? null;
    taken.set(paymentId, (taken.get(paymentId) ?? 0) + e.amountCents);
  }
  const { paymentsCents, receivedCents, keptCents } = summarize(ledger);
  const forgiven = summarize(ledger.filter((e) => e.note === REFUND_WAIVER_NOTE)).waivedCents;
  const entries: EntryInput[] = [
    ...[...taken].map(([paymentId, cents]) => ({
      kind: "payment" as const,
      amountCents: -cents,
      paymentId,
    })),
    { kind: "refund", amountCents: receivedCents - paymentsCents },
    { kind: "kept", amountCents: -keptCents },
  ];
  return [
    ...entries.map((entry) => ({ ...entry, note, ...by })),
    { kind: "waiver" as const, amountCents: forgiven, note: REFUND_WAIVER_NOTE, ...by },
  ].filter((entry) => entry.amountCents !== 0);
}
