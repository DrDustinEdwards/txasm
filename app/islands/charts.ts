// The charts island (devkit's startIslands, app/site.ts): on a page whose server-drawn charts name it, it draws each
// at its column's width and adds Enarratio's enhancement layer (keyboard walk, tooltips, legend filters, downloads).
// Only those pages load Enarratio's redraw code. Same-origin, no inline script, so the hash CSP holds.
import { redrawCharts } from "enarratio/redraw";

let started = false;

export default function charts(): void {
  if (started) return;
  started = true;
  redrawCharts();
}
