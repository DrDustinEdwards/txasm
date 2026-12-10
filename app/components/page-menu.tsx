import { FormMenu } from "capsomer/react/menu";
import "capsomer/menu.css";
import "capsomer/popover.css";

export interface PageMenuItem {
  label: string;
  href: string;
}

/**
 * The page's secondary buttons (exports, badges, a second page) folded into one "More" menu, so the first screen
 * shows the data and the one main action. Plain links in a disclosure, so it costs no script. Written to move to
 * Capsomer unchanged.
 */
export function PageMenu({
  items,
  label = "More",
}: {
  items: readonly PageMenuItem[];
  label?: string;
}) {
  return (
    <FormMenu
      label={label}
      items={items.map((item) => ({ label: item.label, value: item.href, href: item.href }))}
    />
  );
}
