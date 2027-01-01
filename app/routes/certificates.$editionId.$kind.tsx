import type { Route } from "./+types/certificates.$editionId.$kind";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { refuse, requireActor } from "~/lib/auth.server";
import { getDataAccess, ValidationError } from "~/lib/data-access";
import { CERTIFICATE_KINDS } from "~/lib/data-access/certificates";
import { renderCertificates } from "~/lib/certificate-html";
import { printResponse } from "~/lib/print-pdf.server";
import { fileOrRefusal, refusalOrFile } from "~/lib/file-route";

// A certificate PDF: all of a kind with no ?key (the chair), or the one whose key is given (the chair, or the person it is
// for once the chair has released them). The data layer decides who may have which.
async function file({ request, context, params }: Route.LoaderArgs) {
  const kind = CERTIFICATE_KINDS.find((known) => known === params.kind);
  if (!kind) throw new Response("Not found", { status: 404 });
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const key = new URL(request.url).searchParams.get("key") ?? undefined;
  const print = await getDataAccess(env)
    .certificates.forPrint(actor, params.editionId, kind, key)
    .catch((error: unknown) => {
      if (error instanceof ValidationError) throw new Response(error.message, { status: 400 });
      refuse(error, request, "certificate");
    });
  const html = renderCertificates({ ...print, kind });
  const one = print.recipients.length === 1 ? ` ${print.recipients[0].name}` : "";
  return printResponse(
    request,
    env,
    actor.userId,
    html,
    `${print.meeting} ${kind} certificate${one ? one : "s"}`,
    "The certificates",
  );
}

export const middleware: Route.MiddlewareFunction[] = [fileOrRefusal(file)];
export const loader: (args: Route.LoaderArgs) => Promise<Response> = refusalOrFile(file);

// Never drawn: it is here so that a refusal is a page (lib/file-route.ts).
export default function File() {
  return null;
}
