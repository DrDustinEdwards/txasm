import type { HeaderGroup } from "capsomer/react/site-header";
import { routerRenderLink } from "capsomer/react/link";
import { PAGES } from "~/lib/page-names";
import "~/styles/meetings-menu.css";

/** The next meeting as the header shows it, made on the server by the layout's loader (menuMeeting), so the hydrated
 * pages carry no date formatting for it. */
export interface MenuMeeting {
  slug: string;
  name: string;
  /** Dates and city, "April 1–3, 2027 · Cedar Hill", or "". */
  line: string;
  submitOpen: boolean;
  /** The program is public (the meeting is scheduled). */
  programOut: boolean;
  /** The accepted abstracts are public, which can come after the program. */
  abstractsOut: boolean;
}

/** A header link with a stable id. */
const link = (label: string, href: string) => ({ id: `${href}-${label}`, label, href });

/** A header link to one of the public pages, by the name the page itself carries. */
export const pageLink = (page: { name: string; path: string }) => link(page.name, page.path);

const PAST: HeaderGroup = {
  label: "Past Meetings",
  links: [pageLink(PAGES.meetings), pageLink(PAGES.programs), pageLink(PAGES.abstracts)],
};

const BRANCH: HeaderGroup = {
  label: "Branch",
  links: [
    pageLink(PAGES.trail),
    pageLink(PAGES.history),
    pageLink(PAGES.archives),
    pageLink(PAGES.sponsorship),
  ],
};

function nextLinks(next: MenuMeeting) {
  return [
    pageLink(PAGES.registration),
    ...(next.submitOpen ? [link("Submit an Abstract", `/submit/${next.slug}`)] : []),
    ...(next.programOut ? [link("Program", `/meetings/${next.slug}/program`)] : []),
    ...(next.abstractsOut ? [link("Abstracts", `/meetings/${next.slug}/abstracts`)] : []),
  ];
}

/** The Meetings menu's groups: the phone sheet lists these, and `isOn` reads them for the current section. */
export function meetingsGroups(next: MenuMeeting | null): HeaderGroup[] {
  return [...(next ? [{ label: next.name, links: nextLinks(next) }] : []), PAST, BRANCH];
}

function Column({ group }: { group: HeaderGroup }) {
  return (
    <div>
      <div className="cap-site-header-panel-label">{group.label}</div>
      <ul className="cap-site-header-panel-list">
        {group.links.map((item) => (
          <li key={item.id}>{routerRenderLink({ href: item.href ?? "", children: item.label })}</li>
        ))}
      </ul>
    </div>
  );
}

/** The Meetings menu on a wide screen: the next meeting on the branch's navy, as the home page's band shows it, beside
 * the archive and the branch's own pages (the old site's Meetings menu held all three). */
export function MeetingsPanel({ next }: { next: MenuMeeting | null }) {
  return (
    <div className="mm" data-next={next ? "" : undefined}>
      {next ? (
        <div className="mm-next">
          <div className="cap-site-header-panel-label">Next Meeting</div>
          <p className="mm-name">{next.name}</p>
          {next.line ? <p className="mm-when">{next.line}</p> : null}
          <ul className="cap-site-header-panel-list">
            {nextLinks(next).map((item) => (
              <li key={item.id}>{routerRenderLink({ href: item.href, children: item.label })}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <Column group={PAST} />
      <Column group={BRANCH} />
    </div>
  );
}
