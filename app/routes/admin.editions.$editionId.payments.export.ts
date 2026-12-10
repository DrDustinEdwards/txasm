import type { Route } from "./+types/admin.editions.$editionId.payments.export";
import { requireRegistrationsEdition } from "~/lib/auth.server";
import { csvFile } from "~/lib/csv.server";
import { PAYMENT_CSV_HEADER, paymentCsvRow } from "~/lib/payment-list-view";

/** The meeting's payments as a CSV file, one row per payment, with the same columns as the Payments list. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireRegistrationsEdition(request, params.editionId);
  const rows = (await da.paymentList.list(actor, edition.id)).filter((row) => row.taken);
  return csvFile("payments.csv", [PAYMENT_CSV_HEADER, ...rows.map(paymentCsvRow)]);
}
