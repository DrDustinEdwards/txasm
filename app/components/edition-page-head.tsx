import type { ReactNode } from "react";
import { Stack } from "capsomer/react/stack";
import { ButtonLink } from "capsomer/react/link";
import { useIsAdmin } from "~/components/admin-action";

/**
 * The head of a page about one meeting: its title, then the places an organizer goes next as a row of buttons that
 * wraps on a phone. The meeting's name is in the admin frame above, so it is not repeated here.
 */
export function EditionPageHead({
  title,
  edition,
  links = [],
  children,
}: {
  title: string;
  edition: { id: string; name: string };
  links?: { to: string; label: string; adminOnly?: boolean }[];
  children?: ReactNode;
}) {
  // A chair may not open the meeting's settings, fees or roles, so those buttons are for admins only.
  const isAdmin = useIsAdmin();
  const all = [
    ...links,
    { to: `/admin/editions/${edition.id}`, label: "Edit meeting", adminOnly: true },
  ].filter((l) => isAdmin || !l.adminOnly);
  return (
    <Stack gap={3}>
      <h1 className="page-title">{title}</h1>
      <nav aria-label={`${title}: related pages`} className="cap-cluster">
        {all.map((l) => (
          <ButtonLink key={l.to} to={l.to} size="sm">
            {l.label}
          </ButtonLink>
        ))}
      </nav>
      {children}
    </Stack>
  );
}
