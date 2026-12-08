import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";

/**
 * Says the new page's title after an in-app navigation (WCAG 4.1.3). A client-side route change updates the title and
 * the content but leaves focus on the link that was used, and a screen reader says nothing. The region is in the
 * page from the start, empty, so the text arriving in it is announced; it says nothing on the first load (the
 * browser has announced the page itself) and nothing when only the query string or hash changes.
 */
export function RouteAnnouncer() {
  const { pathname } = useLocation();
  const first = useRef(true);
  const [said, setSaid] = useState("");
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    // The route's meta sets document.title in its own effect; read it after that has run.
    const timer = setTimeout(() => setSaid(document.title), 150);
    return () => clearTimeout(timer);
  }, [pathname]);
  return (
    <p role="status" className="cap-sr-only" data-route-announcer>
      {said}
    </p>
  );
}
