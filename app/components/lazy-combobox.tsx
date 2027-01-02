import { lazy } from "react";
import "capsomer/combobox.css";
import "capsomer/listbox.css";

// Capsomer's free-text combobox is built on Base UI (about 35 KB gzip), which nothing else on a form needs before the
// page is in use: it loads in its own chunk. The server renders it whole; until the chunk arrives, hydration keeps
// that HTML.
export const ComboboxFreeText = lazy(() =>
  import("capsomer/react/combobox").then((m) => ({ default: m.ComboboxFreeText })),
);
