import type { ReactNode } from "react";
import { useRouteLoaderData } from "react-router";
import { ButtonLink, Link } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import { Text } from "capsomer/react/text";

/** Whether the person is a platform admin, from the admin shell's own loader (a chair may open fewer pages). */
export function useIsAdmin(): boolean {
  return useRouteLoaderData<{ isAdmin: boolean }>("routes/admin.layout")?.isAdmin ?? false;
}

/**
 * A link to a page only a platform admin may open (meeting stage and dates, fees, roles). An admin gets the link; a
 * chair, who would get a 403 there, sees the same control where they look for it, unavailable and labeled Admin only.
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
  if (!useIsAdmin()) {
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
        <Pill tone="muted">Admin only</Pill>
      </span>
    );
  }
  return button ? <ButtonLink to={to}>{children}</ButtonLink> : <Link to={to}>{children}</Link>;
}
