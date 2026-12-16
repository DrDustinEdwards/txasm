import { redirect } from "react-router";

// The newsletters are listed in the Archives, in its year table: the old list's address goes there.
export function loader() {
  throw redirect("/archives#newsletters", 301);
}
