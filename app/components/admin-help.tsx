import type { HeaderHelp } from "capsomer/react/site-header";
import { Tour, tourAvailable } from "capsomer/react/tour";
import { useState } from "react";
import { useLocation, useNavigate, useNavigation } from "react-router";
import { useMeetingPages } from "~/components/admin-action";
import { GUIDES, RUNNING_A_MEETING, guideTour } from "~/lib/admin-guides";
import "capsomer/tour.css";

const TOUR_COOKIE = "txasm-tour";

/** Where a running tour is, carried in the address's own state so it follows the person from page to page. */
type TourAt = { id: string; from: string; at: number };
const QUICK: TourAt = { id: "quick", from: "overview", at: 0 };

/** Whether this browser has taken or hidden the meeting tour in the last six months. */
export function tourSeen(cookie: string | null): boolean {
  return (cookie ?? "").split(/;\s*/).includes(`${TOUR_COOKIE}=seen`);
}

/**
 * The Overview's offer for someone new or back after a year: Quick Tour behind one button, never started on its own.
 * It goes away, for six months in this browser, once the tour is started or the button is hidden. Help keeps it.
 */
export function TourOffer() {
  const [hidden, setHidden] = useState(false);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const seen = () => {
    document.cookie = `${TOUR_COOKIE}=seen; path=/admin; max-age=15552000; samesite=lax; secure`;
    setHidden(true);
  };
  return (
    <p className="cap-cluster" hidden={hidden}>
      <button
        type="button"
        className="cap-btn"
        data-size="sm"
        onClick={() => {
          seen();
          void navigate(pathname, { replace: true, state: { tour: QUICK } });
        }}
      >
        Quick Tour
      </button>
      <button type="button" className="cap-btn" data-variant="quiet" data-size="sm" onClick={seen}>
        Hide
      </button>
    </p>
  );
}

/**
 * Help for the admin shell: the menu's rows (Quick Tour, Show Me How for the open page, every guide) and the tour they
 * start. A tour runs page by page: the last step's button on a page opens the next page and carries on there.
 * `pageId` is the open page's id in the menu; `meetingId` the meeting the tours walk through.
 */
export function useAdminHelp(pageId: string | undefined, meetingId: string | undefined) {
  const pages = useMeetingPages(meetingId ?? null);
  const navigate = useNavigate();
  const location = useLocation();
  const idle = useNavigation().state === "idle";

  const tourPages = ({ id, from }: TourAt) =>
    (id === QUICK.id
      ? RUNNING_A_MEETING
      : guideTour(GUIDES.find((guide) => guide.id === id)?.steps ?? [], from)
    ).flatMap((part) => {
      const href = pages.get(`meeting:${part.page}`)?.href;
      return href ? [{ href, steps: part.steps }] : [];
    });
  const go = (tour: TourAt) => {
    const href = tourPages(tour)[tour.at]?.href;
    if (href) void navigate(href, { replace: href === location.pathname, state: { tour } });
    else void navigate(location.pathname, { replace: true, state: null });
  };

  const at = (location.state as { tour?: TourAt } | null)?.tour;
  const part = at && tourPages(at)[at.at];
  const steps = part && part.href === location.pathname ? part.steps : [];
  const more = at ? at.at + 1 < tourPages(at).length : false;

  const page = pageId?.replace(/^meeting:/, "") ?? "";
  const shown = GUIDES.filter((guide) => guideTour(guide.steps, page).length > 0);
  const help: HeaderHelp = {
    groups: [
      {
        links: [
          ...(meetingId ? [{ label: "Quick Tour", onClick: () => go(QUICK) }] : []),
          ...shown.map((guide) => ({
            // One guide covers most pages; a page in two says which guide each row walks through.
            label: shown.length > 1 ? `Show Me How: ${guide.title}` : "Show Me How",
            onClick: () => go({ id: guide.id, from: page, at: 0 }),
          })),
        ],
      },
      {
        label: "Guides",
        links: GUIDES.map((guide) => ({ label: guide.title, href: `/admin/guides#${guide.id}` })),
      },
    ].filter((group) => group.links.length > 0),
  };
  return {
    help,
    tour: (
      <Tour
        steps={steps}
        open={idle && steps.length > 0}
        labels={{ done: more ? "Next Page" : "Done" }}
        onEnd={(how) => {
          // A part with nothing to point at (a page this person sees differently) is passed over, not the tour's end.
          const on = how === "done" || !tourAvailable(steps);
          go(at && on ? { ...at, at: at.at + 1 } : { ...QUICK, at: -1 });
        }}
      />
    ),
  };
}
