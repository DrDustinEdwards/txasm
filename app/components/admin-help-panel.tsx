import { Dialog, DialogBody, DialogClose, DialogHeader, DialogTitle } from "capsomer/react/dialog";
import { Link } from "capsomer/react/link";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Tour, type TourStep } from "capsomer/react/tour";
import { useState } from "react";
import { GUIDES, RUNNING_A_MEETING } from "~/lib/admin-guides";
import "capsomer/dialog.css";

/**
 * Help, from the question mark in the admin top bar: the Guides' steps for the page that is open, each with its Show
 * Me How, in a side panel that leaves the page where it is. `pageId` is the open page's id in the menu.
 */
export default function AdminHelpPanel({
  pageId,
  open,
  onOpenChange,
}: {
  pageId: string | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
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
          onOpenChange(false);
          requestAnimationFrame(() => setTour(show));
        }}
      >
        {label}
      </button>
    </div>
  );
  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange} placement="right">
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
              <Link to="/admin/guides" onClick={() => onOpenChange(false)}>
                {steps.length > 0 ? "All Guides" : "Guides: each part of a meeting, step by step"}
              </Link>
            </Text>
          </Stack>
        </DialogBody>
        <DialogClose />
      </Dialog>
      <Tour steps={tour ?? []} open={tour !== null} onEnd={() => setTour(null)} />
    </>
  );
}
