import type { HeaderGroup } from "capsomer/react/site-header";
import { routerRenderLink } from "capsomer/react/link";
import { dateRange } from "~/lib/meeting-display";
import "~/styles/meetings-menu.css";

/** The next meeting as the header shows it: what the layout's loader reads from editions.listUpcoming. */
export interface MenuMeeting {
  slug: string;
  name: string;
  city: string | null;
  meetingStartsAt: Date | null;
  meetingEndsAt: Date | null;
  submission: string;
}

/** A header link with a stable id. */
export const link = (label: string, href: string) => ({ id: `${href}-${label}`, label, href });

const PAST: HeaderGroup = {
  label: "Past Meetings",
  links: [
    link("All meetings", "/meetings"),
    link("Search abstracts", "/meetings#search-heading"),
    link("Abstract books", "/archive/abstract-books"),
    link("Programs", "/archive/programs"),
  ],
};

const BRANCH: HeaderGroup = {
  label: "Branch",
  links: [
    link("Newsletters", "/newsletters"),
    link("Trail", "/trail"),
    link("Sponsorship", "/sponsorship"),
  ],
};

function nextLinks(next: MenuMeeting) {
  return [
    link("Registration Information", "/registration"),
    ...(next.submission === "open" ? [link("Submit an Abstract", `/submit/${next.slug}`)] : []),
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
  const when = next ? dateRange(next.meetingStartsAt, next.meetingEndsAt) : "";
  return (
    <div className="mm" data-next={next ? "" : undefined}>
      {next ? (
        <div className="mm-next">
          <div className="cap-site-header-panel-label">Next Meeting</div>
          <p className="mm-name">{next.name}</p>
          {when || next.city ? (
            <p className="mm-when">{[when, next.city].filter(Boolean).join(" · ")}</p>
          ) : null}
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
