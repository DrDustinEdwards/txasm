import { redirect } from "react-router";
import type { Route } from "./+types/history.$slug";

// The written histories moved to the Archives with the rest of the documents: an old link lands on the same document.
export function loader({ params }: Route.LoaderArgs) {
  throw redirect(`/archives/${encodeURIComponent(params.slug)}`, 301);
}
