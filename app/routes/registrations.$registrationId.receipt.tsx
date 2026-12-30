import type { Route } from "./+types/registrations.$registrationId.receipt";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { refuse, requireActor } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { dateRange } from "~/lib/meeting-display";
import { receiptKind, renderReceipt } from "~/lib/receipt-html";
import { printResponse } from "~/lib/print-pdf.server";

// A registration's receipt, or its invoice while it is active and unpaid: the person who registered, or the meeting's chair.
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const { registration, edition } = await da.registrationOwn
    .receipt(actor, params.registrationId)
    .catch((error: unknown) => refuse(error, request, "receipt"));
  const settings = await da.settings.get();
  const html = renderReceipt({
    organization: settings.orgName,
    contactEmail: settings.contactEmail,
    meeting: edition.name,
    meetingDates: dateRange(edition.meetingStartsAt, edition.meetingEndsAt) || null,
    paymentInstructions: edition.paymentInstructions,
    registration,
  });
  const kind = ["invoice", "balance"].includes(receiptKind(registration)) ? "invoice" : "receipt";
  return printResponse(
    request,
    env,
    actor.userId,
    html,
    `${edition.name} ${kind} ${registration.lastName || registration.id.slice(0, 8).toUpperCase()}`,
    `The ${kind}`,
  );
}
