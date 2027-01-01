import type { Route } from "./+types/registrations.$registrationId.receipt";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { refuse, requireActor } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { dateRange } from "~/lib/meeting-display";
import { receiptKind, renderReceipt } from "~/lib/receipt-html";
import { printResponse } from "~/lib/print-pdf.server";
import { fileOrRefusal, refusalOrFile } from "~/lib/file-route";

// A registration's receipt, or its invoice while it is active and unpaid: the person who registered, or the meeting's chair.
async function file({ request, context, params }: Route.LoaderArgs) {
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

export const middleware: Route.MiddlewareFunction[] = [fileOrRefusal(file)];
export const loader: (args: Route.LoaderArgs) => Promise<Response> = refusalOrFile(file);

// Never drawn: it is here so that a refusal is a page (lib/file-route.ts).
export default function File() {
  return null;
}
