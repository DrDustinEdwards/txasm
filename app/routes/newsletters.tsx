import { redirect } from "react-router";

// The newsletters are listed on History, in its year table: the old list's address goes there.
export function loader() {
  throw redirect("/history#newsletters", 301);
}
