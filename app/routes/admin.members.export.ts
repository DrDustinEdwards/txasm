import type { Route } from "./+types/admin.members.export";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea } from "~/lib/auth.server";
import { csvFile } from "~/lib/csv.server";
import { getDataAccess } from "~/lib/data-access";
import { centralDay } from "~/lib/format";
import { MEMBERSHIP_KIND_LABELS } from "~/lib/membership-labels";

const day = centralDay;

/** The members list as a CSV file: current members, or lapsed ones with ?show=lapsed. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireArea(request, "people");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const lapsed = new URL(request.url).searchParams.get("show") === "lapsed";
  const members = await da.memberships.list(actor, { lapsed });
  return csvFile(lapsed ? "lapsed-members.csv" : "members.csv", [
    [
      "Name",
      "Institution",
      "Email",
      "Became a member",
      "Meeting",
      "Category",
      "From",
      "Until",
      "Last active",
    ],
    ...members.map((m) => [
      m.name,
      m.institution,
      m.email,
      MEMBERSHIP_KIND_LABELS[m.kind],
      m.meeting,
      m.category,
      day(m.startsAt),
      day(m.endsAt),
      m.lastActive ? day(new Date(m.lastActive)) : "",
    ]),
  ]);
}
