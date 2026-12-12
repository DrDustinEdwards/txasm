import { useMemo } from "react";
import { ChartFrame } from "capsomer/react/chart-frame";
import { barChart } from "enarratio/lite/bar";
import "capsomer/chart-frame.css";
import "capsomer/enarratio.css";
import type { ReviewProgress } from "~/lib/review-progress";

// One bar for each reviewer: reviews sent and reviews still waiting.
export function ReviewBars({ chart }: { chart: NonNullable<ReviewProgress["chart"]> }) {
  const draw = useMemo(
    () => (width: number, fit: { height?: number }) =>
      barChart({ ...chart.options, width, ...fit }),
    [chart],
  );
  return <ChartFrame draw={draw} gridlines="x" />;
}
