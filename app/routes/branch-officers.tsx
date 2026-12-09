import "capsomer/tabs.css";
import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "capsomer/react/tabs";
import type { Route } from "./+types/branch-officers";
import { pageHead, siteLabels } from "~/lib/site-meta";
import { PAGES } from "~/lib/page-names";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import {
  getDataAccess,
  type Officer,
  type PastOfficer,
  type PastOfficerTab,
} from "~/lib/data-access";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import homeStyles from "~/styles/home-officers.css?url";
import { PersonLink } from "~/components/person-link";

export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: homeStyles }];

export const headers = () => publicPageHeaders();

export async function loader({ context }: Route.LoaderArgs) {
  return getDataAccess(context.get(cloudflareContext).env).branchOfficers.getPage();
}

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: "/branch-officers",
    name: PAGES.officers.name,
    description: `Current officers, advisory board, and past officers of the ${siteLabels(matches).full}.`,
  });
}

// A past term is shown as the record has it ("2023-2025"), newest first; a row with no readable year goes last.
function startYear(entry: PastOfficer): number {
  const match = /^(\d{4})/.exec(entry.term ?? "");
  return match ? Number(match[1]) : -1;
}

/** A name, bold, linked to the person's page when they have one. */
function PersonName({ name, profile }: { name: string; profile?: string }) {
  return (
    <strong>
      <PersonLink name={name} profile={profile} />
    </strong>
  );
}

function OfficeTable({ tab }: { tab: PastOfficerTab }) {
  const entries = [...tab.entries].sort((a, b) => startYear(b) - startYear(a));
  return (
    <table className="cap-table ho-past-table">
      <caption className="cap-sr-only">Past {tab.label}</caption>
      <colgroup>
        <col className="ho-term-col" />
        <col />
      </colgroup>
      <thead className="cap-sr-only">
        <tr>
          <th scope="col">Term</th>
          <th scope="col">Name and institution</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((entry, i) => (
          <tr key={`${entry.term}-${entry.name}-${i}`}>
            <th scope="row" className="ho-term">
              {entry.term ?? "Not recorded"}
            </th>
            <td>
              {entry.name ? (
                <>
                  <PersonName name={entry.name} profile={entry.profile} />
                  {entry.institution ? (
                    <span className="ho-inst-inline"> {entry.institution}</span>
                  ) : null}
                </>
              ) : (
                <Text as="span" tone="muted">
                  Not recorded
                </Text>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// One tab per office, as the old site had them (Capsomer's tabs: arrow, Home and End keys). The page does not hydrate,
// so the tabs island (app/islands/tabs.ts) wires the server's markup.
function PastOfficersTabs({ tabs }: { tabs: PastOfficerTab[] }) {
  return (
    <div data-island="tabs">
      <Tabs defaultValue={tabs[0]?.id ?? ""} data-cap="tabs">
        <TabsList aria-label="Past branch officers by office">
          {tabs.map((tab) => (
            <TabsTrigger key={tab.id} value={tab.id}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {tabs.map((tab) => (
          <TabsContent key={tab.id} value={tab.id}>
            <OfficeTable tab={tab} />
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}

function Contact({ officer }: { officer: Officer }) {
  return (
    <span className="ho-contact">
      {officer.phone ? <a href={`tel:${officer.phone}`}>{officer.phone}</a> : null}
      {officer.email ? <a href={`mailto:${officer.email}`}>{officer.email}</a> : null}
    </span>
  );
}

export default function BranchOfficers({ loaderData }: Route.ComponentProps) {
  const { officers, board, pastTabs } = loaderData;
  // The president comes first, as on the old site.
  const tabs = [...pastTabs].sort(
    (a, b) => Number(b.id === "president") - Number(a.id === "president"),
  );

  return (
    <Stack gap={7}>
      <Stack as="header" gap={4}>
        <Title as="h1" size={2}>
          {PAGES.officers.name}
        </Title>
        <nav aria-label="On this page" className="page-jump">
          <a href="#current">Current Officers</a>
          {board.length > 0 ? <a href="#board">Advisory Board</a> : null}
          {tabs.length > 0 ? <a href="#past">Past Branch Officers</a> : null}
        </nav>
      </Stack>

      <Stack as="section" gap={3} id="current" aria-labelledby="current-heading">
        <Title as="h2" size={4} id="current-heading">
          Current Officers
        </Title>
        {officers.length === 0 ? (
          <Text tone="muted">No officers are listed.</Text>
        ) : (
          <ul className="ho-officers">
            {officers.map((o) => (
              <li key={`${o.role}-${o.name}`}>
                <span>
                  <PersonName name={o.name} profile={o.profile} />
                  <span className="ho-inst">{o.role}</span>
                  <span className="ho-inst">{o.affiliation}</span>
                  {o.location ? <span className="ho-inst">{o.location}</span> : null}
                </span>
                <Contact officer={o} />
              </li>
            ))}
          </ul>
        )}
      </Stack>

      {board.length > 0 ? (
        <Stack as="section" gap={3} id="board" aria-labelledby="board-heading">
          <Title as="h2" size={4} id="board-heading">
            Advisory Board
          </Title>
          <ul className="ho-board">
            {board.map((m) => (
              <li key={m.name}>
                <PersonName name={m.name} profile={m.profile} />
                <span className="ho-inst">{m.institution}</span>
              </li>
            ))}
          </ul>
        </Stack>
      ) : null}

      {tabs.length > 0 ? (
        <Stack as="section" gap={3} id="past" aria-labelledby="past-heading">
          <Title as="h2" size={4} id="past-heading">
            Past Branch Officers
          </Title>
          <PastOfficersTabs tabs={tabs} />
        </Stack>
      ) : null}
    </Stack>
  );
}
