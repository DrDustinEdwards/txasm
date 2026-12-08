import { readForm } from "@dustinedwards/site-runtime/body";
import { env } from "cloudflare:workers";
import { requireChair } from "./auth.server";
import { getDataAccess } from "./data-access";
import { FORM_LIMIT } from "./form.server";

/** A chair's post on a judging page: the actor, the judging data access and a reader for the form's text fields. */
export async function chairJudgingForm(request: Request, editionId: string) {
  const { actor } = await requireChair(request, editionId);
  const form = await readForm(request, FORM_LIMIT);
  return {
    actor,
    judging: getDataAccess(env).judging,
    field: (name: string) => String(form.get(name) ?? ""),
  };
}
