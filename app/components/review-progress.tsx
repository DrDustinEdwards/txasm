import { lazy, Suspense } from "react";
import { Meter } from "capsomer/react/meter";
import "capsomer/meter.css";
import type { ReviewProgress as Progress } from "~/lib/review-progress";

// The bars' code (Capsomer's chart frame and Enarratio's bar chart) loads in its own chunk, so the page's first load
// does not wait for it (devkit-route-weight). The server renders the bars whole; until the chunk arrives, hydration
// keeps that HTML.
const Bars = lazy(() => import("./review-bars").then((m) => ({ default: m.ReviewBars })));

// Reviews in against reviews assigned, and a bar for each reviewer when there are two or more, so a chair sees who is
// behind and whether the work is spread evenly. The numbers come from the same assignments the table below lists.
export function ReviewProgress({ progress }: { progress: Progress }) {
  return (
    <>
      <Meter
        label="Reviews In"
        value={progress.submitted}
        max={progress.assigned}
        valueText={progress.summary}
        display={`${progress.submitted} of ${progress.assigned}`}
      />
      {progress.chart ? (
        <Suspense fallback={null}>
          <Bars chart={progress.chart} />
        </Suspense>
      ) : null}
    </>
  );
}
