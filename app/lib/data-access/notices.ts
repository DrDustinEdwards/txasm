import { and, desc, eq, inArray, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { SentEmailOutcome } from "../../db/outreach-schema";
import type { SentEmailKind } from "../vocab";
import type { DB } from "./core";
import { summaryOf } from "./registration-ledger";

// What the site's own notices need to say and to whom: a machine reader like the payment webhook's, with no acting
// user, called only by app/lib/notify.server.ts after the write it reports has happened. Each notice goes to the
// account that did the thing (its verified sign-in address), never to an address someone typed into a form, so the
// site cannot be made to mail a stranger.
const meetingColumns = {
  editionId: schema.edition.id,
  meetingName: schema.edition.name,
  meetingSlug: schema.edition.slug,
  isTest: schema.edition.isTest,
};

export function createNotices(db: DB) {
  return {
    /** An abstract, its meeting and the account that submitted it. */
    async abstract(abstractId: string) {
      const [row] = await db
        .select({
          ...meetingColumns,
          title: schema.abstract.title,
          email: schema.user.email,
          name: schema.user.name,
        })
        .from(schema.abstract)
        .innerJoin(schema.edition, eq(schema.edition.id, schema.abstract.editionId))
        .innerJoin(schema.user, eq(schema.user.id, schema.abstract.submitterId))
        .where(eq(schema.abstract.id, abstractId));
      return row ?? null;
    },

    /** A registration, its meeting and the account that made it. */
    async registration(registrationId: string) {
      const [row] = await db
        .select({
          ...meetingColumns,
          firstName: schema.registration.firstName,
          lastName: schema.registration.lastName,
          categoryLabel: schema.registration.categoryLabel,
          totalCents: schema.registration.totalCents,
          currency: schema.registration.currency,
          paymentStatus: schema.registration.paymentStatus,
          noRefundAfter: schema.registration.noRefundAfter,
          heldByAttendee: schema.registration.heldByAttendee,
          attendeeEmail: schema.registration.email,
          email: schema.user.email,
          name: schema.user.name,
        })
        .from(schema.registration)
        .innerJoin(schema.edition, eq(schema.edition.id, schema.registration.editionId))
        .innerJoin(schema.user, eq(schema.user.id, schema.registration.registeredById))
        .where(eq(schema.registration.id, registrationId));
      if (!row) return null;
      // The change a "changed" notice reports: the latest one made to it; and where its money stands.
      const [change] = await db
        .select({
          kind: schema.registrationEntry.kind,
          fromText: schema.registrationEntry.fromText,
          toText: schema.registrationEntry.toText,
        })
        .from(schema.registrationEntry)
        .where(
          and(
            eq(schema.registrationEntry.registrationId, registrationId),
            inArray(schema.registrationEntry.kind, ["adjustment", "transfer"]),
          ),
        )
        .orderBy(desc(schema.registrationEntry.createdAt))
        .limit(1);
      const reg = await db.query.registration.findFirst({
        where: eq(schema.registration.id, registrationId),
      });
      const money = reg ? await summaryOf(db, reg) : null;
      // Mail about a registration goes to whoever controls it: the account that made it, or, once handed over to the
      // person it is for, that person. (Mail about money someone paid goes to the payer: notices.payment.)
      const { attendeeEmail, ...rest } = row;
      return {
        ...rest,
        email: row.heldByAttendee ? attendeeEmail : row.email,
        name: row.heldByAttendee ? `${row.firstName} ${row.lastName}`.trim() : row.name,
        change: change ?? null,
        // Owed back is never more than was received: a refund is owed only for money that was paid.
        balanceCents: Math.max(money?.balanceCents ?? 0, -(money?.receivedCents ?? 0)),
        keptCents: money?.keptCents ?? 0,
      };
    },

    /** A payment the provider took, its meeting and the account that paid. */
    async payment(paymentId: string) {
      const [row] = await db
        .select({
          ...meetingColumns,
          // A pretend payment is the test: real money taken in a test meeting is told plainly, for what was taken.
          isTest: sql<boolean>`${schema.edition.isTest} and ${schema.payment.pretend}`.mapWith(
            Boolean,
          ),
          amountCents: sql<number>`coalesce(${schema.payment.capturedCents}, ${schema.payment.amountCents})`,
          currency: schema.payment.currency,
          captureId: schema.payment.providerCaptureId,
          email: schema.user.email,
          name: schema.user.name,
        })
        .from(schema.payment)
        .innerJoin(schema.edition, eq(schema.edition.id, schema.payment.editionId))
        .innerJoin(schema.user, eq(schema.user.id, schema.payment.payerId))
        .where(eq(schema.payment.id, paymentId));
      return row ?? null;
    },

    /**
     * Who is told when money needs an organizer: the meeting's chairs and the current officers given Registrations and
     * Payments. (The settings' contact address is added by the caller; an admin comes from the site's own list, not a row.)
     */
    async organizers(editionId: string): Promise<string[]> {
      const chairs = await db
        .select({ email: schema.user.email })
        .from(schema.roleGrant)
        .innerJoin(schema.user, eq(schema.user.id, schema.roleGrant.userId))
        .where(
          and(
            eq(schema.roleGrant.role, "chair"),
            eq(schema.roleGrant.status, "active"),
            eq(schema.roleGrant.editionId, editionId),
          ),
        );
      const officers = await db
        .select({ email: schema.user.email, areas: schema.officerAccess.areas })
        .from(schema.officerAccess)
        .innerJoin(schema.user, eq(schema.user.id, schema.officerAccess.userId))
        .innerJoin(
          schema.branchOfficer,
          eq(schema.officerAccess.officerId, schema.branchOfficer.id),
        )
        .where(eq(schema.branchOfficer.section, "officer"));
      return [
        ...chairs.map((row) => row.email),
        ...officers
          .filter((row) => row.areas.split(",").includes("registrations"))
          .map((row) => row.email),
      ];
    },

    /** The dispute or reversal a notice is about (by the provider's id for it), with what the payment was. */
    async dispute(paymentId: string, caseId: string) {
      const [row] = await db
        .select({
          ...meetingColumns,
          kind: schema.paymentDispute.kind,
          status: schema.paymentDispute.status,
          reason: schema.paymentDispute.reason,
          outcome: schema.paymentDispute.outcome,
          amountCents: schema.paymentDispute.amountCents,
          returnedCents: schema.paymentDispute.returnedCents,
          currency: schema.paymentDispute.currency,
          respondBy: schema.paymentDispute.respondBy,
          captureId: schema.payment.providerCaptureId,
        })
        .from(schema.paymentDispute)
        .innerJoin(schema.payment, eq(schema.payment.id, schema.paymentDispute.paymentId))
        .innerJoin(schema.edition, eq(schema.edition.id, schema.paymentDispute.editionId))
        .where(
          and(
            eq(schema.paymentDispute.paymentId, paymentId),
            eq(schema.paymentDispute.providerDisputeId, caseId),
          ),
        );
      return row ?? null;
    },

    /** A meeting by id, for a notice about a role in it. */
    async meeting(editionId: string) {
      const [row] = await db
        .select(meetingColumns)
        .from(schema.edition)
        .where(eq(schema.edition.id, editionId));
      return row ?? null;
    },

    /** One line in the meeting's sent-mail log for a notice the site sent by itself: no sender is named. */
    async log(row: {
      editionId: string;
      kind: SentEmailKind;
      toEmail: string;
      toName?: string | null;
      subject: string;
      outcome: SentEmailOutcome;
      detail?: string | null;
    }) {
      await db.insert(schema.sentEmail).values({
        editionId: row.editionId,
        kind: row.kind,
        toEmail: row.toEmail.trim().toLowerCase(),
        toName: row.toName ?? null,
        subject: row.subject,
        outcome: row.outcome,
        detail: row.detail ?? null,
        sentById: null,
      });
    },
  };
}
