import type { Route } from "./+types/admin.editions.$editionId.registrations.export";
import { requireChairEdition } from "~/lib/auth.server";
import { csvResponse } from "~/lib/csv.server";

/** The meeting's registrations as a CSV file, one row per attendee. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const rows = await da.registrations.listForEdition(actor, edition.id);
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
      "Status",
      "Payment",
      "Method",
      "Reference",
      "Dietary",
      "Access needs",
      "Emergency contact",
      "Photos OK",
      "Checked in",
    ],
    ...rows.map((row) => [
      row.lastName,
      row.firstName,
      row.badgeName ?? `${row.firstName} ${row.lastName}`,
      row.email,
      row.institution,
      row.categoryLabel,
      row.items.map((item) => `${item.quantity} x ${item.label}`).join("; "),
      (row.totalCents / 100).toFixed(2),
      row.status,
      row.paymentStatus,
      row.paymentMethod,
      row.paymentRef,
      row.dietary,
      row.accessNeeds,
      row.emergencyContact,
      row.photoOk ? "yes" : "no",
      row.checkedInAt ? "yes" : "no",
    ]),
  ];
  return csvResponse("registrations.csv", lines);
}
