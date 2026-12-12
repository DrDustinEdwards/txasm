import { lazy, Suspense } from "react";
import type { ActivityInput } from "~/lib/activity-chart";

// The chart's code (Capsomer's chart frame and Enarratio's line chart) loads in its own chunk, so the overview's first
// load does not wait for it (devkit-route-weight). The server renders the chart whole; until the chunk arrives,
// hydration keeps that HTML.
const Chart = lazy(() => import("./activity-chart").then((m) => ({ default: m.ActivityChart })));

export function ActivityChart(props: { input: ActivityInput; title: string; empty: string }) {
  return (
    <Suspense fallback={null}>
      <Chart {...props} />
    </Suspense>
  );
}
