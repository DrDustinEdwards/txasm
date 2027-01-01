import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogHeader,
  DialogTitle,
  useDialog,
} from "capsomer/react/dialog";
import { Icon } from "capsomer/react/icons";
import { Link } from "capsomer/react/link";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Tour, type TourStep } from "capsomer/react/tour";
import { useState } from "react";
import { GUIDES, RUNNING_A_MEETING } from "~/lib/admin-guides";
import "capsomer/dialog.css";
import "capsomer/tour.css";

const TOUR_COOKIE = "txasm-tour";
// A question mark in a circle, drawn as Capsomer draws its own icons.
const HELP_ICON =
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

/**
 * Help, in the admin top bar: the Guides' steps for the page that is open, each with its Show Me How, in a side panel
 * that leaves the page where it is. `pageId` is the open page's id in the menu.
 */
export function useAdminHelp(pageId: string | undefined) {
  const dialog = useDialog();
  const [tour, setTour] = useState<TourStep[] | null>(null);
  const steps = GUIDES.flatMap((guide) => guide.steps).filter(
    (step) => step.page && `meeting:${step.page}` === pageId,
  );
  // The tour starts once the panel has closed and handed focus back, and is drawn outside the panel it was asked from.
  const starts = (label: string, show: TourStep[]) => (
    <div>
      <button
        type="button"
        className="cap-btn"
        data-size="sm"
        onClick={() => {
          dialog.hide();
          requestAnimationFrame(() => setTour(show));
        }}
      >
        {label}
      </button>
    </div>
  );
  return {
    extra: { id: "help", label: "Help", icon: <Icon d={HELP_ICON} />, onClick: dialog.show },
    panel: (
      <>
        <Dialog {...dialog.props} placement="right">
          <DialogHeader>
            <DialogTitle>Help</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <Stack gap={5}>
              {pageId === "meeting:overview" ? starts("Take the Tour", RUNNING_A_MEETING) : null}
              {steps.map((step) => (
                <Stack key={step.title} gap={2}>
                  <Text weight="strong">{step.title}</Text>
                  <Text>{step.text}</Text>
                  {step.show ? starts("Show Me How", step.show) : null}
                </Stack>
              ))}
              <Text>
                <Link to="/admin/guides" onClick={dialog.hide}>
                  {steps.length > 0 ? "All Guides" : "Guides: each part of a meeting, step by step"}
                </Link>
              </Text>
            </Stack>
          </DialogBody>
          <DialogClose />
        </Dialog>
        <Tour steps={tour ?? []} open={tour !== null} onEnd={() => setTour(null)} />
      </>
    ),
  };
}
