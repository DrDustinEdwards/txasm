import { and, eq, inArray, or } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { type DB, NotFoundError, ValidationError } from "./core";

/**
 * What takes a checkout's money. A real meeting is always `live`. A test meeting is `test` (the Test Payment: no network,
 * no money) unless every registration in the cart carries a fee marked Real Payment, which is `live`: the one way a test
 * meeting reaches the live provider.
 */
export type PaymentChannel = "live" | "test";

export const MIXED_CART =
  "A Real Payment fee takes money and the other fees of a test meeting do not, so they cannot be paid together. Pay for one kind first, then the other.";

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
  const real = await db
    .select({ id: schema.registration.id })
    .from(schema.registration)
    .where(
      and(
        inList(schema.registration.id, registrationIds),
        or(
          inArray(
            schema.registration.categoryId,
            db
              .select({ id: schema.registrationCategory.id })
              .from(schema.registrationCategory)
              .where(eq(schema.registrationCategory.realPayment, true)),
          ),
          inArray(
            schema.registration.id,
            db
              .select({ id: schema.registrationItem.registrationId })
              .from(schema.registrationItem)
              .innerJoin(
                schema.registrationCategory,
                eq(schema.registrationCategory.id, schema.registrationItem.categoryId),
              )
              .where(eq(schema.registrationCategory.realPayment, true)),
          ),
        ),
      ),
    );
  if (real.length === 0) return "test";
  if (real.length === registrationIds.length) return "live";
  throw new ValidationError(MIXED_CART);
}
