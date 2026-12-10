import { useNavigate } from "react-router";
import { Menu } from "capsomer/react/menu";
import "capsomer/menu.css";

export interface PageMenuItem {
  label: string;
  href: string;
  /** A file or another page the browser loads itself (an export), rather than a page of this app. */
  document?: boolean;
}

/**
 * The page's secondary buttons (exports, badges, a second page) folded into one "More" menu, so the first screen
 * shows the data and the one main action. Written to move to Capsomer unchanged.
 */
export function PageMenu({
  items,
  label = "More",
}: {
  items: readonly PageMenuItem[];
  label?: string;
}) {
  const navigate = useNavigate();
  return (
    <Menu
      label={label}
      items={items.map((item) => ({
        label: item.label,
        onSelect: () => {
          if (item.document) window.location.assign(item.href);
          else void navigate(item.href);
        },
      }))}
    />
  );
}
