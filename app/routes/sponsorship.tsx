import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { ButtonLink, Link } from "capsomer/react/link";
import { CtaBand } from "capsomer/react/cta-band";
import { DataTable } from "capsomer/react/table";
import type { Route } from "./+types/sponsorship";
import { pageHead } from "~/lib/site-meta";
import homeStyles from "~/styles/home-officers.css?url";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";

export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: homeStyles }];

export const headers = () => publicPageHeaders();

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: "/sponsorship",
    name: "Sponsorship",
    description:
      "Sponsor the Texas Branch ASM meetings and support student microbiologists across Texas.",
  });
}

const SPONSOR_REGISTRATION_URL = "https://formsmarts.com/form/2gh9";

const NO = "Not included";

// One row per benefit, one column per level. Every level also gets recognition on the conference website, a thank-you
// during the conference, and the chance to hand out materials at registration (listed above the table).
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
    benefit: "In the conference program book",
    values: {
      Platinum: "Full-page advertisement",
      Gold: "Half-page advertisement",
      Silver: "Quarter-page advertisement",
      Bronze: "Recognition",
    },
  },
  {
    benefit: "Premium display table in the reception area outside the main lecture hall",
    values: {
      Platinum: "Yes, for the whole meeting (limited, first come, first served)",
      Gold: NO,
      Silver: NO,
      Bronze: NO,
    },
  },
  {
    benefit: "Vendor table at the Friday lunch and poster session",
    values: {
      Platinum: "Yes, an additional table",
      Gold: "Yes",
      Silver: "Yes",
      Bronze: "Yes",
    },
  },
  {
    benefit: "Free registration",
    values: {
      Platinum: "Full conference, 2 representatives",
      Gold: "Main conference day, 2 representatives",
      Silver: "Main conference day, 1 representative",
      Bronze: "Main conference day, 1 representative",
    },
  },
  {
    benefit: "Free parking",
    values: {
      Platinum: "2 representatives",
      Gold: "2 representatives",
      Silver: "1 representative",
      Bronze: "1 representative",
    },
  },
];

const EVERY_LEVEL = [
  "Recognition on the conference website",
  "Thanks from the podium during the conference",
  "A chance to provide promotional materials, literature, or branded giveaways at attendee registration",
];

export default function Sponsorship() {
  return (
    <Stack gap={7}>
      <Stack as="header" gap={4}>
        <Title as="h1" size={2}>
          Sponsorship
        </Title>
        <p className="cap-muted cap-measure">
          Sponsors help the branch keep meeting registration affordable, fund the student awards,
          and support travel for early-career researchers. Support is welcome from companies,
          laboratories, academic departments, and individuals.
        </p>
        <p>
          <ButtonLink href={SPONSOR_REGISTRATION_URL} variant="primary">
            Sponsor registration
          </ButtonLink>
        </p>
      </Stack>

      <Stack as="section" aria-labelledby="tiers-heading" gap={4}>
        <Title id="tiers-heading" size={4}>
          Sponsorship levels
        </Title>
        <Stack gap={2}>
          <Text weight="strong">Every level includes</Text>
          <Text as="ul" className="bullets">
            {EVERY_LEVEL.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </Text>
        </Stack>
        <DataTable
          caption="What each sponsorship level includes"
          captionHidden
          reflow
          rows={BENEFIT_ROWS}
          rowKey={(r) => r.benefit}
          empty="No levels are listed."
          columns={[
            { key: "benefit", header: "Benefit", cell: (r) => <strong>{r.benefit}</strong> },
            ...LEVELS.map((level) => ({
              key: level,
              label: `${level}, ${AMOUNTS[level]}`,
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
      </Stack>

      <p className="cap-muted cap-measure">
        The conference program book stays online on this site after the meeting, so sponsors and
        advertisers keep their visibility.
      </p>

      <CtaBand
        title="Become a sponsor"
        actions={
          <>
            <ButtonLink href={SPONSOR_REGISTRATION_URL} variant="primary">
              Sponsor registration
            </ButtonLink>
            <Link to="/contact">Questions? Contact the branch</Link>
          </>
        }
      >
        Pick a level above and register with the form. Your support keeps meetings affordable and
        funds student awards.
      </CtaBand>
    </Stack>
  );
}
