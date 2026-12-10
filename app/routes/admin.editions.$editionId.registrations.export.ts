import type { Route } from "./+types/admin.editions.$editionId.registrations.export";
import { requireRegistrationsEdition } from "~/lib/auth.server";
import { csvFile } from "~/lib/csv.server";
import { isAdmin } from "~/lib/data-access";
import { moneyInputValue } from "@dustinedwards/site-runtime/money";
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS } from "~/lib/vocab";

/** The meeting's registrations as a CSV file, one row per attendee. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireRegistrationsEdition(request, params.editionId);
  const every = await da.registrations.listForEdition(actor, edition.id);
  // `ids` limits the file to ticked rows (Export Selected on the list).
  const only = new Set(new URL(request.url).searchParams.getAll("ids"));
  const rows = only.size > 0 ? every.filter((row) => only.has(row.id)) : every;
  // Dietary, access and emergency-contact details are the admin's; a chair's file has no such columns.
  const sensitive = isAdmin(actor);
  const lines: unknown[][] = [
    [
      "Last name",
      "First name",
      "Badge name",
      "Email",
      "Institution",
      "Type",
      "Add-ons",
      "Total",
      "Currency",
      "Status",
      "Payment",
      "Method",
      "Reference",
      ...(sensitive ? ["Dietary", "Access needs", "Emergency contact"] : []),
      "Photos OK",
      "Checked in",
      "Paid",
      "Balance due",
      "Refund owed",
    ],
    ...rows.map((row) => [
      row.lastName,
      row.firstName,
      row.badgeName ?? `${row.firstName} ${row.lastName}`,
      row.email,
      row.institution,
      row.categoryLabel,
      row.items.map((item) => `${item.quantity} x ${item.label}`).join("; "),
      moneyInputValue(row.totalCents, row.currency),
      row.currency.toUpperCase(),
      row.status === "canceled" ? "Canceled" : "Active",
      PAYMENT_STATUS_LABELS[row.paymentStatus],
      row.paymentMethod ? PAYMENT_METHOD_LABELS[row.paymentMethod] : "",
      row.paymentRef,
      ...(sensitive ? [row.dietary, row.accessNeeds, row.emergencyContact] : []),
      row.photoOk ? "yes" : "no",
      row.checkedInAt ? "yes" : "no",
      moneyInputValue(row.paidCents, row.currency),
      moneyInputValue(row.balanceCents, row.currency),
      moneyInputValue(row.refundOwedCents, row.currency),
    ]),
  ];
  return csvFile("registrations.csv", lines);
}
