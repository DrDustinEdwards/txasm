import type { ReactNode } from "react";
import { useRouteLoaderData } from "react-router";
import { ButtonLink, Link } from "capsomer/react/link";
import { Text } from "capsomer/react/text";

/** Whether the person is a platform admin, from the admin shell's own loader (a chair may open fewer pages). */
export function useIsAdmin(): boolean {
  return useRouteLoaderData<{ isAdmin: boolean }>("routes/admin.layout")?.isAdmin ?? false;
}

/**
 * A link to a page only a platform admin may open (meeting dates, fees, roles). An admin gets the link; a chair, who
 * would get a 403 there, gets a line saying who can do it instead.
 */
export function AdminAction({
  to,
  button = false,
  ownerNote,
  children,
}: {
  to: string;
  button?: boolean;
  ownerNote: string;
  children: ReactNode;
}) {
  if (!useIsAdmin()) {
    return (
      <Text as="span" size="small" tone="muted">
        {ownerNote}
      </Text>
    );
  }
  return button ? <ButtonLink to={to}>{children}</ButtonLink> : <Link to={to}>{children}</Link>;
}
