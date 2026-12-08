import "capsomer/cta-band.css";
import "../styles/awards.css";
import { Title, Text } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { ButtonLink } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { CtaBand } from "capsomer/react/cta-band";
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import type { Route } from "./+types/awards";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { AwardIndex } from "~/components/award-index";
import { pageHead } from "~/lib/site-meta";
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
    name: "Awards",
    description:
      "The named awards of the Texas Branch of the American Society for Microbiology: what each recognizes, who has received it, and how to nominate someone.",
  });
}

export async function loader({ context }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  const list = await da.awards.listWithStats();
  return {
    awards: list.map((a) => ({
      slug: a.slug,
      name: a.name,
      description: a.description,
      summary: a.description ? htmlToText(a.description) : "",
      recipientCount: a.recipientCount,
      firstYear: a.firstYear,
      lastYear: a.lastYear,
    })),
  };
}

export default function Awards({ loaderData }: Route.ComponentProps) {
  const { awards } = loaderData;
  return (
    <Stack gap={6}>
      <Stack as="header" gap={3}>
        <Title as="h1" size={2}>
          Awards
        </Title>
        <Text className="aw-lead">
          The Texas Branch recognizes student research, teaching, mentoring and service. Open an
          award to see what it honors and everyone who has received it.
        </Text>
        <div>
          <ButtonLink to="/award-nominations" variant="primary">
            How to nominate someone
          </ButtonLink>{" "}
          <ButtonLink to="/awardees">Find a recipient</ButtonLink>
        </div>
      </Stack>

      <section aria-labelledby="all-awards">
        <Stack gap={3}>
          <Title as="h2" size={4} id="all-awards">
            All {awards.length} awards
          </Title>
          {awards.length === 0 ? (
            <Empty kind="nothing-yet" title="No awards yet." />
          ) : (
            <AwardIndex awards={awards} />
          )}
        </Stack>
      </section>

      <CtaBand
        title="Know someone who deserves one?"
        actions={
          <ButtonLink to="/award-nominations" variant="primary">
            Read the nomination rules
          </ButtonLink>
        }
      >
        Faculty and graduate student awards are by nomination or application. Student presentation
        awards go to the best talks and posters at each meeting.
      </CtaBand>
    </Stack>
  );
}
