import { useState } from "react";

/** The open rows with one flipped: closed if it was open, open if it was closed. */
export const flipped = (id: string) => (now: ReadonlySet<string>) => {
  const next = new Set(now);
  if (!next.delete(id)) next.add(id);
  return next;
};

/** The rows of a table whose edit panel is open: a set of ids and a toggle. */
export function useOpenRows() {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  return { open, toggle: (id: string) => setOpen(flipped(id)) };
}

/**
 * A row's one visible action when the row edits in place: it opens the panel under the row (the table's `rowDetail`).
 * The label names the row for a screen reader, so no two rows share a name.
 */
export function EditToggle({
  open,
  onToggle,
  subject,
  label = "Edit",
}: {
  open: boolean;
  onToggle: () => void;
  subject: string;
  label?: string;
}) {
  return (
    <button
      type="button"
      className="cap-btn"
      data-size="sm"
      aria-expanded={open}
      onClick={onToggle}
    >
      {label}
      <span className="cap-sr-only"> {subject}</span>
    </button>
  );
}
