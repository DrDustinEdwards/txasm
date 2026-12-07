import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { ButtonLink, Link } from "capsomer/react/link";
import type { Route } from "./+types/sponsorship";
import { pageHead } from "~/lib/site-meta";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";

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

type SponsorTier = {
  name: string;
  amount: string;
  audience: string;
  benefits: string[];
};

// Every level gets recognition, a program-book listing, a thank-you from the podium and parking; the levels
// differ in ad size, table, registrations and handouts. Carried over from the live page's current levels.
const COMMON_BENEFITS = [
  "Recognition on the conference website",
  "Verbal acknowledgment during the conference",
];
const HANDOUTS =
  "Opportunity to provide promotional materials, literature, or branded giveaways at attendee registration";

const SPONSOR_TIERS: SponsorTier[] = [
  {
    name: "Platinum",
    amount: "$2,000",
    audience: "Premier partners and corporate sponsors.",
    benefits: [
      COMMON_BENEFITS[0],
      "Full-page advertisement in the conference program book",
      COMMON_BENEFITS[1],
      "Premium display table in the reception area directly outside the main lecture hall for the duration of the meeting (highest attendee traffic; limited availability on a first-come, first-served basis)",
      "Additional vendor table opportunity during the Friday lunch and poster session",
      "Complimentary full conference registration for two representatives",
      "Complimentary parking for two representatives",
      HANDOUTS,
    ],
  },
  {
    name: "Gold",
    amount: "$1,000",
    audience: "Mid-tier sponsors or returning partners.",
    benefits: [
      COMMON_BENEFITS[0],
      "Half-page advertisement in the conference program book",
      COMMON_BENEFITS[1],
      "Vendor display table during the Friday lunch and poster session",
      "Complimentary conference registration for two representatives on the main conference day",
      "Complimentary parking for two representatives",
      HANDOUTS,
    ],
  },
  {
    name: "Silver",
    amount: "$500",
    audience: "Community-based businesses, nonprofits, and small foundations.",
    benefits: [
      COMMON_BENEFITS[0],
      "Quarter-page advertisement in the conference program book",
      COMMON_BENEFITS[1],
      "Vendor display table during the Friday lunch and poster session",
      "Complimentary conference registration for one representative on the main conference day",
      "Complimentary parking for one representative",
      HANDOUTS,
    ],
  },
  {
    name: "Bronze",
    amount: "$250",
    audience: "Individual donors, alumni, and friends of the meeting.",
    benefits: [
      COMMON_BENEFITS[0],
      "Recognition in the conference program book",
      COMMON_BENEFITS[1],
      "Vendor display table during the Friday lunch and poster session",
      "Complimentary conference registration for one representative on the main conference day",
      "Complimentary parking for one representative",
      HANDOUTS,
    ],
  },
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

      <Stack as="section" aria-labelledby="tiers-heading">
        <Title id="tiers-heading" size={4}>
          Sponsorship levels
        </Title>
        <ul className="cap-grid" data-cols="2">
          {SPONSOR_TIERS.map((tier) => (
            <li key={tier.name}>
              <article className="cap-card">
                <hgroup>
                  <h3>{tier.name}</h3>
                  <p>{tier.amount}</p>
                </hgroup>
                <Stack gap={2}>
                  <Text size="small" tone="muted">
                    {tier.audience}
                  </Text>
                  <Text as="ul" size="small" tone="muted" className="bullets tier-benefits">
                    {tier.benefits.map((benefit) => (
                      <li key={benefit}>{benefit}</li>
                    ))}
                  </Text>
                </Stack>
              </article>
            </li>
          ))}
        </ul>
      </Stack>

      <p className="cap-muted cap-measure">
        The conference program book stays online on this site after the meeting, so sponsors and
        advertisers keep their visibility.
      </p>

      <Stack as="section" aria-labelledby="contact-heading" gap={3}>
        <Title id="contact-heading" size={4}>
          Become a sponsor
        </Title>
        <p className="cap-measure">
          <a href={SPONSOR_REGISTRATION_URL}>Sponsor registration form</a> ·{" "}
          <Link to="/contact">Contact</Link>
        </p>
      </Stack>
    </Stack>
  );
}
