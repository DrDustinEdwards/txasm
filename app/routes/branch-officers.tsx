import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Panel } from "capsomer/react/panel";
import { Disclosure } from "capsomer/react/disclosure";
import type { Route } from "./+types/branch-officers";
import { pageHead } from "~/lib/site-meta";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import {
  getDataAccess,
  type Officer,
  type PastOfficer,
  type PastOfficerTab,
} from "~/lib/data-access";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import homeStyles from "~/styles/home-officers.css?url";

export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: homeStyles }];

export const headers = () => publicPageHeaders();

export async function loader({ context }: Route.LoaderArgs) {
  return getDataAccess(context.get(cloudflareContext).env).branchOfficers.getPage();
}

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: "/branch-officers",
    name: "Branch officers",
    description:
      "Current officers, advisory board, and past officers of the Texas Branch of the American Society for Microbiology.",
  });
}

// A past term is shown as the record has it ("2023-2025"); its decade comes from the first year in it. A row with no
// readable year goes to the last group, never to a guessed decade.
function startYear(entry: PastOfficer): number | null {
  const match = /^(\d{4})/.exec(entry.term ?? "");
  return match ? Number(match[1]) : null;
}

interface Era {
  id: string;
  label: string;
  entries: PastOfficer[];
}

function groupByDecade(tab: PastOfficerTab): Era[] {
  const byDecade = new Map<number, PastOfficer[]>();
  const undated: PastOfficer[] = [];
  for (const entry of tab.entries) {
    const year = startYear(entry);
    if (year === null) {
      undated.push(entry);
      continue;
    }
    const decade = Math.floor(year / 10) * 10;
    byDecade.set(decade, [...(byDecade.get(decade) ?? []), entry]);
  }
  const eras: Era[] = [...byDecade.entries()]
    .sort(([a], [b]) => b - a)
    .map(([decade, entries]) => ({
      id: `${tab.id}-${decade}s`,
      label: `${decade}s`,
      entries: entries.sort((a, b) => (startYear(b) ?? 0) - (startYear(a) ?? 0)),
    }));
  if (undated.length > 0) {
    eras.push({ id: `${tab.id}-undated`, label: "Dates not recorded", entries: undated });
  }
  return eras;
}

function EraTable({ era, office }: { era: Era; office: string }) {
  return (
    <section className="ho-era" aria-label={`${office}, ${era.label}`}>
      <Title as="h4" size={5}>
        {era.label}
      </Title>
      <table className="cap-table ho-era-table">
        <caption className="cap-sr-only">
          {office}, {era.label}
        </caption>
        <thead className="cap-sr-only">
          <tr>
            <th scope="col">Term</th>
            <th scope="col">Name and institution</th>
          </tr>
        </thead>
        <tbody>
          {era.entries.map((entry, i) => (
            <tr key={`${entry.term}-${entry.name}-${i}`}>
              <th scope="row" className="ho-term">
                {entry.term ?? "Not recorded"}
              </th>
              <td>
                {entry.name ? (
                  <>
                    <strong>{entry.name}</strong>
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
    </section>
  );
}

function Eras({ tab }: { tab: PastOfficerTab }) {
  return (
    <div className="ho-eras">
      {groupByDecade(tab).map((era) => (
        <EraTable key={era.id} era={era} office={tab.label} />
      ))}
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
  // Presidents lead the history; the other offices fold away under it.
  const presidents = pastTabs.find((t) => t.id === "president") ?? null;
  const otherOffices = pastTabs.filter((t) => t !== presidents);
  const presidentEras = presidents ? groupByDecade(presidents) : [];

  return (
    <Stack gap={7}>
      <Stack as="header" gap={4}>
        <Title as="h1" size={2}>
          Branch officers
        </Title>
        <Text size="lead" tone="ink" className="cap-measure">
          Elected officers and volunteers from member institutions across Texas organize the
          twice-yearly meetings, steward the awards and represent Texas microbiologists to the
          national society.
        </Text>
        <nav aria-label="On this page" className="ho-jump">
          <a href="#current">Current officers</a>
          {board.length > 0 ? <a href="#board">Advisory board</a> : null}
          {presidents ? <a href="#presidents">Past presidents</a> : null}
          {otherOffices.length > 0 ? <a href="#other-offices">Other past offices</a> : null}
        </nav>
      </Stack>

      <Panel title="Current officers" level={2} id="current">
        {officers.length === 0 ? (
          <Text tone="muted">No officers are listed.</Text>
        ) : (
          <ul className="ho-officers">
            {officers.map((o) => (
              <li key={`${o.role}-${o.name}`}>
                <Text as="span" size="small" tone="muted" weight="strong" className="ho-office">
                  {o.role}
                </Text>
                <span>
                  <strong>{o.name}</strong>
                  <span className="ho-inst">{o.affiliation}</span>
                  {o.location ? <span className="ho-inst">{o.location}</span> : null}
                </span>
                <Contact officer={o} />
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {board.length > 0 ? (
        <Panel title="Advisory board" level={2} id="board" count={board.length}>
          <ul className="ho-board">
            {board.map((m) => (
              <li key={m.name}>
                <strong>{m.name}</strong>
                <span className="ho-inst">{m.institution}</span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {presidents ? (
        <Stack as="section" gap={4} id="presidents" aria-labelledby="presidents-heading">
          <Title as="h2" size={4} id="presidents-heading">
            Past presidents
          </Title>
          <nav aria-label="Presidents by decade" className="ho-jump">
            {presidentEras.map((era) => (
              <a key={era.id} href={`#${era.id}`}>
                {era.label}
              </a>
            ))}
          </nav>
          <div className="ho-eras">
            {presidentEras.map((era) => (
              <div key={era.id} id={era.id} className="ho-era-anchor">
                <EraTable era={era} office="President" />
              </div>
            ))}
          </div>
        </Stack>
      ) : null}

      {otherOffices.length > 0 ? (
        <Stack as="section" gap={3} id="other-offices" aria-labelledby="other-offices-heading">
          <Title as="h2" size={4} id="other-offices-heading">
            Other past offices
          </Title>
          {otherOffices.map((tab) => (
            <Disclosure
              key={tab.id}
              variant="card"
              summary={`${tab.label} (${tab.entries.length})`}
            >
              <Eras tab={tab} />
            </Disclosure>
          ))}
        </Stack>
      ) : null}
    </Stack>
  );
}
