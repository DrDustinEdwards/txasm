import { useEffect } from "react";

// A group in Capsomer's admin menu (.cap-admin-group) has a label and its links and cannot fold. This makes each
// label (but the open meeting's own) a toggle once the page has hydrated: a button with aria-expanded, Enter and Space,
// and a chevron drawn by css/admin-nav.css. The folded state lives in a cookie that the layout's loader reads, so the
// server renders the folded groups already hidden (the same css rule, written by foldedStyle) and nothing moves when
// the page hydrates. Written to move into Capsomer's admin-shell unchanged: it knows nothing of txasm.

const NAV_FOLD_COOKIE = "txasm_nav_folded";

/** The folded group names a cookie header holds (names are URI-encoded, joined by commas). */
export function readFolded(cookie: string | null | undefined): string[] {
  const raw = (cookie ?? "")
    .split(/;\s*/)
    .find((part) => part.startsWith(`${NAV_FOLD_COOKIE}=`))
    ?.slice(NAV_FOLD_COOKIE.length + 1);
  if (!raw) return [];
  return raw
    .split(",")
    .map((name) => {
      try {
        return decodeURIComponent(name);
      } catch {
        return "";
      }
    })
    .filter(Boolean);
}

export function writeFolded(folded: readonly string[]): string {
  const value = folded.map(encodeURIComponent).join(",");
  return `${NAV_FOLD_COOKIE}=${value}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

export function NavGroupToggles({
  folded,
  onFold,
  skip,
  signature,
}: {
  folded: readonly string[];
  onFold: (label: string) => void;
  /** Group labels that stay open (the meeting's own name). */
  skip: readonly string[];
  /** Changes whenever the menu's groups do, so labels that are new get their toggle. */
  signature: string;
}) {
  useEffect(() => {
    const menu = document.getElementById("cap-admin-menu");
    if (!menu) return;
    for (const label of menu.querySelectorAll<HTMLElement>(".cap-admin-group-label")) {
      const name = label.textContent?.trim() ?? "";
      if (skip.includes(name)) continue;
      label.setAttribute("role", "button");
      label.tabIndex = 0;
      label.dataset.navToggle = "";
      label.setAttribute("aria-expanded", String(!folded.includes(name)));
    }
    const toggle = (event: Event) => {
      const label = (event.target as HTMLElement).closest<HTMLElement>("[data-nav-toggle]");
      if (!label) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
      }
      onFold(label.textContent?.trim() ?? "");
    };
    menu.addEventListener("click", toggle);
    menu.addEventListener("keydown", toggle);
    return () => {
      menu.removeEventListener("click", toggle);
      menu.removeEventListener("keydown", toggle);
    };
  }, [folded, onFold, skip, signature]);
  return null;
}
