import { and, eq } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { type DB, NotFoundError, ValidationError } from "./core";

/**
 * What takes a checkout's money. A real meeting is always `live`. A test meeting is `test` (the Test Payment: no network,
 * no money) unless every fee in the cart is marked Real Payment, which is `live`: the one way a test
 * meeting reaches the live provider.
 */
export type PaymentChannel = "live" | "test";

export const MIXED_CART =
  "A Real Payment fee takes money and the other fees of a test meeting do not, so they cannot be paid together. Register and pay for one kind, then the other.";

/**
 * The channel of a cart. Refused when a test meeting's cart mixes a Real Payment fee with pretend ones: the first would
 * take money and the others none, and one payment cannot be both, so the payer pays them one at a time.
 */
export async function channelOf(
  db: DB,
  editionId: string,
  registrationIds: string[],
): Promise<PaymentChannel> {
  const ed = await db.query.edition.findFirst({
    columns: { isTest: true },
    where: eq(schema.edition.id, editionId),
  });
  if (!ed) throw new NotFoundError();
  if (!ed.isTest) return "live";
  const [registrations, items, realFees] = await Promise.all([
    db
      .select({
        id: schema.registration.id,
        categoryId: schema.registration.categoryId,
        totalCents: schema.registration.totalCents,
      })
      .from(schema.registration)
      .where(inList(schema.registration.id, registrationIds)),
    db
      .select()
      .from(schema.registrationItem)
      .where(inList(schema.registrationItem.registrationId, registrationIds)),
    db
      .select({ id: schema.registrationCategory.id })
      .from(schema.registrationCategory)
      .where(
        and(
          eq(schema.registrationCategory.editionId, editionId),
          eq(schema.registrationCategory.realPayment, true),
        ),
      ),
  ]);
  // Every type and add-on that costs something, so a pretend price is never charged beside a real one.
  const charged = registrations.flatMap((row) => {
    const own = items.filter((item) => item.registrationId === row.id);
    const addonCents = own.reduce((sum, item) => sum + item.amountCents * item.quantity, 0);
    return [
      ...(row.totalCents > addonCents ? [row.categoryId] : []),
      ...own.filter((item) => item.amountCents > 0).map((item) => item.categoryId),
    ];
  });
  const real = charged.filter((id) => realFees.some((fee) => fee.id === id));
  if (real.length === 0) return "test";
  if (real.length === charged.length) return "live";
  throw new ValidationError(MIXED_CART);
}
