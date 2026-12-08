import type { Route } from "./+types/admin.members.export";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin } from "~/lib/auth.server";
import { csvResponse } from "~/lib/csv.server";
import { getDataAccess } from "~/lib/data-access";
import { MEMBERSHIP_KIND_LABELS } from "~/lib/vocab";

const day = (date: Date) => date.toISOString().slice(0, 10);

/** The members list as a CSV file: current members, or lapsed ones with ?show=lapsed. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const lapsed = new URL(request.url).searchParams.get("show") === "lapsed";
  const members = await da.memberships.list(actor, { lapsed });
  return csvResponse(lapsed ? "lapsed-members.csv" : "members.csv", [
    ["Name", "Institution", "Email", "Became a member", "Meeting", "From", "Until"],
    ...members.map((m) => [
      m.name,
      m.institution,
      m.email,
      MEMBERSHIP_KIND_LABELS[m.kind],
      m.meeting,
      day(m.startsAt),
      day(m.endsAt),
    ]),
  ]);
}
