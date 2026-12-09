import { redirect } from "react-router";
import type { Route } from "./+types/archive.$category";

// The abstract books and the programs are listed with their meetings now: the Meetings page's Past Meetings, kept to
// the meetings that have one. Each document keeps its own page under /archive/<category>/<slug>.
const LISTED_AT: Record<string, string> = {
  "abstract-books": "/meetings?has=abstract-book#past-heading",
  programs: "/meetings?has=program#past-heading",
};

export function loader({ params }: Route.LoaderArgs) {
  const to = Object.hasOwn(LISTED_AT, params.category) ? LISTED_AT[params.category] : undefined;
  if (!to) throw new Response("Archive not found.", { status: 404 });
  throw redirect(to, 301);
}
