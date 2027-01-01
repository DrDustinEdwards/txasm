import type { ReactNode } from "react";
import { useParams, useRouteLoaderData } from "react-router";
import { ButtonLink, Link } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import { Text } from "capsomer/react/text";
import { navFor, type NavWho } from "~/lib/admin-nav";

/** Whether the page is in the person's own menu (lib/admin-nav.ts), read from the admin shell's loader. */
function useMayOpen(to: string): boolean {
  const who = useRouteLoaderData<NavWho>("routes/admin.layout");
  const { editionId } = useParams();
  // A page under a menu entry (a tab of Judging) opens for whoever has the entry.
  return (
    who !== undefined &&
    navFor(who, editionId).some(
      (link) => to === link.href || (!link.end && to.startsWith(`${link.href}/`)),
    )
  );
}

/** A meeting's pages this person may open, by menu id ("meeting:fees"), for a page that links into a meeting by name. */
export function useMeetingPages(meetingId: string | null) {
  const who = useRouteLoaderData<NavWho>("routes/admin.layout");
  return new Map(
    who && meetingId ? navFor(who, meetingId).map((page) => [page.id, page] as const) : [],
  );
}

/**
 * A link to a setup page not everyone may open (settings, fees, roles). Whoever has the page in their menu gets the
 * link; anyone else, who would get a 403 there, sees the same control where they look for it, unavailable and labeled
 * Admin Only.
 */
export function AdminAction({
  to,
  button = false,
  children,
}: {
  to: string;
  button?: boolean;
  children: ReactNode;
}) {
  if (!useMayOpen(to)) {
    return (
      <span className="cap-cluster" data-gap="2">
        {button ? (
          <button type="button" className="cap-btn" disabled>
            {children}
          </button>
        ) : (
          <Text as="span" tone="muted">
            {children}
          </Text>
        )}
        <Pill tone="muted">Admin Only</Pill>
      </span>
    );
  }
  return button ? <ButtonLink to={to}>{children}</ButtonLink> : <Link to={to}>{children}</Link>;
}
