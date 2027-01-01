import { Text } from "capsomer/react/text";
import { Tour, type TourStep } from "capsomer/react/tour";
import { lazy, useState } from "react";
import "capsomer/tour.css";

const TOUR_COOKIE = "txasm-tour";
/** A question mark in a circle, drawn as Capsomer draws its own icons. */
export const HELP_ICON =
  "M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01";

/** Whether this browser has taken or hidden the meeting tour in the last six months. */
export function tourSeen(cookie: string | null): boolean {
  return (cookie ?? "").split(/;\s*/).includes(`${TOUR_COOKIE}=seen`);
}

/**
 * The Overview's line for someone new or back after a year: a tour, offered and never started on its own. The line
 * goes away, for six months in this browser, once the tour is taken or the line is hidden.
 */
export function TourOffer({ steps, children }: { steps: TourStep[]; children: string }) {
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const seen = () => {
    document.cookie = `${TOUR_COOKIE}=seen; path=/admin; max-age=15552000; samesite=lax; secure`;
    setHidden(true);
  };
  return (
    <>
      <p className="cap-cluster" hidden={hidden && !open}>
        <Text as="span" tone="muted">
          {children}
        </Text>
        <button type="button" className="cap-btn" data-size="sm" onClick={() => setOpen(true)}>
          Take the Tour
        </button>
        <button
          type="button"
          className="cap-btn"
          data-variant="quiet"
          data-size="sm"
          onClick={seen}
        >
          Hide
        </button>
      </p>
      <Tour
        steps={steps}
        open={open}
        onEnd={() => {
          setOpen(false);
          seen();
        }}
      />
    </>
  );
}

/** The Help panel, fetched the first time Help is pressed: most visits never open it. */
export const LazyHelpPanel = lazy(() => import("./admin-help-panel"));
