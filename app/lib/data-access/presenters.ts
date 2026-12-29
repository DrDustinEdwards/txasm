import { and, asc, desc, eq } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { type Actor, type DB, ForbiddenError, isChair } from "./core";
import { provesIdentity } from "./people-find";

interface PresenterRegistration {
  id: string;
  status: "active" | "canceled";
  paymentStatus: "unpaid" | "paid" | "refunded" | "waived";
  email: string;
  personId: string | null;
}

/**
 * The registration that counts for a presenter, or null. A registration counts while it is active and not refunded
 * (a canceled or refunded place is no place). It is the presenter's when it belongs to the same person record, else when
 * its address is the presenter's printed address or any other address on file for that person.
 */
export function registrationFor(
  presenter: { personId: string | null; email: string | null },
  addresses: ReadonlySet<string>,
  registrations: readonly PresenterRegistration[],
): PresenterRegistration | null {
  const email = presenter.email?.trim().toLowerCase() ?? null;
  return (
    registrations.find(
      (reg) =>
        reg.status === "active" &&
        reg.paymentStatus !== "refunded" &&
        ((presenter.personId !== null && reg.personId === presenter.personId) ||
          (email !== null && reg.email === email) ||
          addresses.has(reg.email)),
    ) ?? null
  );
}

/**
 * The accepted abstracts of a meeting, each with who presents it and the registration that counts for them. A presenter
 * is an author marked as presenting; an abstract with none marked is presented by whoever submitted it. Does not gate:
 * the callers check who is asking.
 */
export async function loadPresenters(db: DB, editionId: string) {
  const abstracts = await db
    .select({
      id: schema.abstract.id,
      code: schema.abstract.code,
      title: schema.abstract.title,
      format: schema.abstract.format,
      submitterId: schema.abstract.submitterId,
    })
    .from(schema.abstract)
    .where(and(eq(schema.abstract.editionId, editionId), eq(schema.abstract.status, "accepted")))
    .orderBy(asc(schema.abstract.code), asc(schema.abstract.title));
  if (abstracts.length === 0) return [];
  const ids = abstracts.map((a) => a.id);
  const [authors, registrations, submitters] = await Promise.all([
    db
      .select()
      .from(schema.author)
      .where(inList(schema.author.abstractId, ids))
      .orderBy(asc(schema.author.ordinal)),
    db
      .select({
        id: schema.registration.id,
        status: schema.registration.status,
        paymentStatus: schema.registration.paymentStatus,
        email: schema.registration.email,
        personId: schema.registration.personId,
      })
      .from(schema.registration)
      .where(eq(schema.registration.editionId, editionId)),
    db
      .select({ id: schema.user.id, name: schema.user.name, email: schema.user.email })
      .from(schema.user)
      .where(
        inList(
          schema.user.id,
          abstracts.map((a) => a.submitterId),
        ),
      ),
  ]);
  const people = [...new Set(authors.flatMap((a) => (a.personId ? [a.personId] : [])))];
  const onFile = people.length
    ? await db
        .select({ personId: schema.personEmail.personId, email: schema.personEmail.email })
        .from(schema.personEmail)
        // Only an address the person proved or the branch's own records hold: one somebody merely typed for them is
        // not theirs to be mailed at or matched by.
        .where(and(inList(schema.personEmail.personId, people), provesIdentity))
        .orderBy(
          desc(schema.personEmail.preferred),
          desc(schema.personEmail.verified),
          asc(schema.personEmail.createdAt),
        )
    : [];
  const addressesOf = (personId: string | null) =>
    new Set(onFile.filter((row) => row.personId === personId).map((row) => row.email));

  return abstracts.map((abs) => {
    const mine = authors.filter((a) => a.abstractId === abs.id);
    const flagged = mine.filter((a) => a.isPresenting);
    const submitter = submitters.find((s) => s.id === abs.submitterId);
    const who =
      flagged.length > 0
        ? flagged.map((a) => ({
            // The key a certificate for this presenter is addressed by.
            key: a.id,
            userId: a.userId,
            name: `${a.firstName} ${a.lastName}`.trim(),
            // The address printed on the abstract, else the best one on file for the person it was matched to.
            email: a.email?.trim().toLowerCase() || [...addressesOf(a.personId)][0] || null,
            personId: a.personId,
          }))
        : [
            {
              key: `submitter-${abs.id}`,
              userId: abs.submitterId,
              name: submitter?.name || submitter?.email || "Submitter",
              email: submitter?.email.trim().toLowerCase() ?? null,
              personId: null,
            },
          ];
    return {
      abstractId: abs.id,
      code: abs.code,
      title: abs.title,
      format: abs.format,
      presenters: who.map((p) => {
        const reg = registrationFor(p, addressesOf(p.personId), registrations);
        return { ...p, registrationId: reg?.id ?? null };
      }),
    };
  });
}

// Presenters against registrations: for each accepted abstract of a meeting, who presents it and whether they have
// registered, so a chair can chase the ones who have not.
export function createPresenters(db: DB) {
  return {
    async listForEdition(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      return loadPresenters(db, editionId);
    },
  };
}
