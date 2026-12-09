import type { Route } from "./+types/certificates.$editionId.$kind";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireActor } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { CERTIFICATE_KINDS } from "~/lib/data-access/certificates";
import { renderCertificates } from "~/lib/certificate-html";
import { printResponse } from "~/lib/print-pdf.server";

// A certificate PDF: all of a kind with no ?key (the chair), or the one whose key is given (the chair, or the person it is
// for once the chair has released them). The data layer decides who may have which.
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const kind = CERTIFICATE_KINDS.find((known) => known === params.kind);
  if (!kind) throw new Response("Not found", { status: 404 });
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const key = new URL(request.url).searchParams.get("key") ?? undefined;
  const print = await getDataAccess(env).certificates.forPrint(actor, params.editionId, kind, key);
  const html = renderCertificates({ ...print, kind });
  const one = print.recipients.length === 1 ? ` ${print.recipients[0].name}` : "";
  return printResponse(
    request,
    env,
    html,
    `${print.meeting} ${kind === "award" ? "award" : "presentation"} certificate${one ? one : "s"}`,
    "The certificates",
  );
}
