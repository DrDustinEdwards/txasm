import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { ButtonLink } from "capsomer/react/link";
import { DataTable } from "capsomer/react/table";
import type { Route } from "./+types/sponsorship";
import { pageHead, siteNameOf } from "~/lib/site-meta";
import { useSiteLabels } from "~/lib/use-site-labels";
import { PAGES } from "~/lib/page-names";
import homeStyles from "~/styles/home-officers.css?url";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";

export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: homeStyles }];

export const headers = () => publicPageHeaders();

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: PAGES.sponsorship.path,
    name: PAGES.sponsorship.name,
    description: `Sponsorship levels and benefits for ${siteNameOf(matches)} meetings.`,
  });
}

const NO = "Not included";
const SPONSOR_FORM = "https://formsmarts.com/form/2gh9";

// The levels, prices and benefits as the old site printed them (live-snapshot-2026-12-07/pages-text/sponsorship.txt).
// One row per benefit, one column per level; the three benefits every level has are listed above the table.
const LEVELS = ["Platinum", "Gold", "Silver", "Bronze"] as const;
type Level = (typeof LEVELS)[number];

interface BenefitRow {
  benefit: string;
  values: Record<Level, string>;
}

const AMOUNTS: Record<Level, string> = {
  Platinum: "$2,000",
  Gold: "$1,000",
  Silver: "$500",
  Bronze: "$250",
};
const AUDIENCES: Record<Level, string> = {
  Platinum: "Premier partners and corporate sponsors",
  Gold: "Mid-tier sponsors or returning partners",
  Silver: "Community-based businesses, nonprofits, and small foundations",
  Bronze: "Individual donors, alumni, and friends of the meeting",
};

const BENEFIT_ROWS: BenefitRow[] = [
  {
    benefit: "Advertisement in the conference program book*",
    values: {
      Platinum: "Full-page advertisement",
      Gold: "Half-page advertisement",
      Silver: "Quarter-page advertisement",
      Bronze: "Recognition",
    },
  },
  {
    benefit:
      "Premium display table in the reception area directly outside the main lecture hall for the duration of the meeting (highest attendee traffic; limited availability on a first-come, first-served basis)",
    values: { Platinum: "Included", Gold: NO, Silver: NO, Bronze: NO },
  },
  {
    benefit: "Vendor table during the Friday lunch and poster session",
    values: {
      Platinum: "Additional vendor table",
      Gold: "Vendor display table",
      Silver: "Vendor display table",
      Bronze: "Vendor display table",
    },
  },
  {
    benefit: "Complimentary conference registration",
    values: {
      Platinum: "Full conference, two representatives",
      Gold: "Main conference day, two representatives",
      Silver: "Main conference day, one representative",
      Bronze: "Main conference day, one representative",
    },
  },
  {
    benefit: "Complimentary parking",
    values: {
      Platinum: "Two representatives",
      Gold: "Two representatives",
      Silver: "One representative",
      Bronze: "One representative",
    },
  },
];

const EVERY_LEVEL = [
  "Recognition on the conference website",
  "Verbal acknowledgment during the conference",
  "Opportunity to provide promotional materials, literature, or branded giveaways at attendee registration",
];

export default function Sponsorship() {
  const labels = useSiteLabels();
  return (
    <Stack gap={6}>
      <Title as="h1" size={2}>
        {PAGES.sponsorship.name}
      </Title>
      <div>
        <ButtonLink href={SPONSOR_FORM} variant="primary">
          Sponsor Registration
        </ButtonLink>
      </div>

      <Stack as="section" aria-labelledby="every-heading" gap={3}>
        <Title id="every-heading" size={4}>
          Every Level Includes
        </Title>
        <Text as="ul" className="bullets">
          {EVERY_LEVEL.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </Text>
      </Stack>

      <div className="ho-levels">
        <DataTable
          caption="Sponsorship levels"
          captionHidden
          reflow
          rows={BENEFIT_ROWS}
          rowKey={(r) => r.benefit}
          empty="No levels are listed."
          columns={[
            { key: "benefit", header: "Benefit", cell: (r) => <strong>{r.benefit}</strong> },
            ...LEVELS.map((level) => ({
              key: level,
              // On a phone each cell carries its column's label: the level, its price and who it is for.
              label: `${level}, ${AMOUNTS[level]}, ${AUDIENCES[level]}`,
              header: (
                <>
                  {level}
                  <span className="ho-level-amount">{AMOUNTS[level]}</span>
                  <span className="ho-level-for">{AUDIENCES[level]}</span>
                </>
              ),
              cell: (r: BenefitRow) => r.values[level],
            })),
          ]}
        />
      </div>

      <Text tone="muted" className="cap-measure">
        *The conference program book will remain available online through the {labels.name} website
        following the meeting, providing continued visibility for sponsors and advertisers.
      </Text>
    </Stack>
  );
}
