import "../styles/awards.css";
import { Stack } from "capsomer/react/stack";
import { Empty } from "capsomer/react/empty";
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import type { Route } from "./+types/awards";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { AwardIndex } from "~/components/award-index";
import { AwardsHead } from "~/components/awards-head";
import { pageHead, siteLabels } from "~/lib/site-meta";
import { PAGES } from "~/lib/page-names";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";

// The page a visitor wants first: which awards exist, what each recognizes, and how to be nominated. The recipient
// search stays at /awardees. (The old /awards redirected there, which answered "who won" instead of "what are the awards".)
//
// TODO (cutover redirects): the live site serves each award at a top-level slug (for example /s-e-sulkin-award). This
// app serves them under /awards/<slug>; legacy-redirects.ts maps them.
export const headers = () => publicPageHeaders();

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: "/awards",
    pageType: "CollectionPage",
    name: PAGES.awards.name,
    description: `The awards of the ${siteLabels(matches).full}.`,
  });
}

export async function loader({ context }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  const list = await da.awards.listWithStats();
  return {
    awards: list.map((a) => ({
      slug: a.slug,
      name: a.name,
      summary: a.description ? htmlToText(a.description) : "",
      firstYear: a.firstYear,
      lastYear: a.lastYear,
    })),
  };
}

export default function Awards({ loaderData }: Route.ComponentProps) {
  const { awards } = loaderData;
  return (
    <Stack gap={6}>
      <AwardsHead current="awards" />
      {awards.length === 0 ? (
        <Empty kind="nothing-yet" title="No awards yet." />
      ) : (
        <AwardIndex awards={awards} />
      )}
    </Stack>
  );
}
