import { useMemo } from "react";
import { ChartFrame } from "capsomer/react/chart-frame";
import { lineChart } from "enarratio/lite/line";
import "capsomer/chart-frame.css";
import "capsomer/enarratio.css";
import { activityChart, type ActivityInput } from "~/lib/activity-chart";

// A meeting's sign-ups or submissions added up by day. The admin area hydrates, so the frame draws at its column's
// width itself. `empty` is the reason there is nothing to draw yet.
export function ActivityChart({
  input,
  title,
  empty,
}: {
  input: ActivityInput;
  title: string;
  empty: string;
}) {
  const chart = useMemo(() => activityChart(input), [input]);
  // One closure per chart: a new one each render would draw it again.
  const draw = useMemo(
    () =>
      chart
        ? (width: number, fit: { height?: number }) =>
            lineChart({ ...chart.options, width, ...fit })
        : undefined,
    [chart],
  );
  if (!draw) return <ChartFrame noData={{ title, reason: empty }} />;
  return <ChartFrame draw={draw} gridlines="y" />;
}
