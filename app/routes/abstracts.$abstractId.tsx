import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import type { Route } from "./+types/abstracts.$abstractId";
import { AbstractReadOnlyPage } from "~/components/abstract-read-only";
import { requireActor } from "~/lib/auth.server";
import { getDataAccess, orNotFound } from "~/lib/data-access";
import { pageTitle } from "~/lib/site-meta";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Abstract"));
}

// An abstract as its co-authors read it; the person who submitted it has the edit page.
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireActor(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const found = await orNotFound(da.abstracts.getCoAuthored(actor, params.abstractId));
  const slot = (await da.program.slotsFor([params.abstractId])).get(params.abstractId) ?? null;
  return { ...found, slot };
}

export default function CoAuthoredAbstract({ loaderData, params }: Route.ComponentProps) {
  const { abstract, edition, category, submitter, authors, affiliations, slot } = loaderData;
  return (
    <AbstractReadOnlyPage
      abstract={{ ...abstract, bodyText: abstract.bodyText ?? "", level: abstract.level ?? "" }}
      edition={edition}
      categoryName={category}
      decision={null}
      abstractId={params.abstractId}
      slot={slot}
      authors={authors}
      affiliations={affiliations}
      submittedBy={submitter ?? ""}
    />
  );
}
