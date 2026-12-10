import { useState } from "react";

/** The rows of a table whose edit panel is open: a set of ids and a toggle. */
export function useOpenRows(initial: readonly string[] = []) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set(initial));
  const toggle = (id: string) =>
    setOpen((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return { open, toggle };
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
