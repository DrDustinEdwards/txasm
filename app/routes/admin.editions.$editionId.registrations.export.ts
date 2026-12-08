import type { Route } from "./+types/admin.editions.$editionId.registrations.export";
import { requireChairEdition } from "~/lib/auth.server";
import { csvFile } from "~/lib/csv.server";
import { isAdmin } from "~/lib/data-access";

/** The meeting's registrations as a CSV file, one row per attendee. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const rows = await da.registrations.listForEdition(actor, edition.id);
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
      "Status",
      "Payment",
      "Method",
      "Reference",
      ...(sensitive ? ["Dietary", "Access needs", "Emergency contact"] : []),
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
      ...(sensitive ? [row.dietary, row.accessNeeds, row.emergencyContact] : []),
      row.photoOk ? "yes" : "no",
      row.checkedInAt ? "yes" : "no",
    ]),
  ];
  return csvFile("registrations.csv", lines);
}
