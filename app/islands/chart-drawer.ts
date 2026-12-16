// The Meetings chart's side drawer (devkit's startIslands, app/site.ts): wires Capsomer's detail panel on the markup
// meetings.tsx renders, so the chart opens from the right over the page and never pushes the list down. Only that page
// names it. The chart inside draws again at the drawer's width when it opens (Enarratio's redraw watches its size).
import { enhance } from "capsomer/behavior/detail-panel";

export default function chartDrawer(element: Element) {
  enhance(element as unknown as Document);
}
