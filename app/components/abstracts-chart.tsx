import { RichText } from "capsomer/react/trusted-html";
import { barChart } from "enarratio/lite/bar";
import { REDRAW_ATTRIBUTE } from "enarratio/redraw/narrow";
import "capsomer/chart-frame.css";
import "capsomer/enarratio.css";
import type { MixChart } from "~/lib/meeting-chart";

// Accepted abstracts at each meeting, drawn here on the server, so the page sends no React for it. The chart island
// (app/islands/charts.ts) draws it again, from the options written beside it, at the column's width and adds the keyboard walk, tooltips and downloads; with
// no script the drawing scales and its words and table are in the page.
export function AbstractsChart({ chart }: { chart: MixChart }) {
  return (
    <div
      className="cap-chart"
      data-gridlines="y"
      data-island="charts"
      {...{ [REDRAW_ATTRIBUTE]: JSON.stringify({ chart: "bar", options: chart.options }) }}
    >
      <RichText className="cap-chart-figure" html={barChart(chart.options)} />
    </div>
  );
}
