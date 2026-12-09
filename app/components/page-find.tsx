import { useState, type ReactNode } from "react";
import { pageHref } from "capsomer/react/pagination";
import { Form } from "react-router";
import { Stack } from "capsomer/react/stack";
import { Link } from "capsomer/react/link";

/**
 * The find box and the row of filter links over a long list. Both write to the address (`q`, `show`), so a filtered
 * list can be linked to and the loader does the filtering.
 */
export function PageFind({
  base,
  q,
  show,
  shows,
  labelFor,
  placeholder,
  extra,
}: {
  base: string;
  q: string;
  show: string;
  shows: readonly { key: string; label: string; count?: number }[];
  labelFor: string;
  placeholder: string;
  extra?: ReactNode;
}) {
  const first = shows[0]?.key ?? "all";
  return (
    <Stack gap={3}>
      <Form method="get" className="cap-cluster" role="search">
        <label htmlFor="q" className="cap-sr-only">
          {labelFor}
        </label>
        <input
          id="q"
          name="q"
          type="search"
          defaultValue={q}
          placeholder={placeholder}
          className="cap-input find"
        />
        {show === first ? null : <input type="hidden" name="show" value={show} />}
        <button type="submit" className="cap-btn" data-size="sm">
          Find
        </button>
        {extra}
      </Form>
      <nav aria-label="Show" className="cap-cluster filter-links">
        {shows.map((item) => (
          <Link
            key={item.key}
            to={`${base}?${new URLSearchParams({ ...(q ? { q } : {}), ...(item.key === first ? {} : { show: item.key }) })}`}
            aria-current={item.key === show ? "page" : undefined}
          >
            {item.label}
            {item.count === undefined ? "" : ` (${item.count})`}
          </Link>
        ))}
      </nav>
    </Stack>
  );
}

/** The page address for a find list: the find box and filter kept (the default filter left out), at page n. */
export function findHref(base: string, q: string, show: string) {
  return (n: number) =>
    pageHref(base, { q: q || undefined, show: show === "all" ? undefined : show }, n);
}

/** The ticked rows of a list: the set, a setter and a toggle for one id. */
export function useTicked() {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return { picked, setPicked, toggle };
}

/** The link-style button beside a ticked list: ticks every row on this page, or clears them once all are ticked. */
export function TickAll({
  ids,
  picked,
  setPicked,
}: {
  ids: readonly string[];
  picked: ReadonlySet<string>;
  setPicked: (next: ReadonlySet<string>) => void;
}) {
  const all = ids.length > 0 && ids.every((id) => picked.has(id));
  return (
    <button
      type="button"
      className="cap-btn"
      data-variant="link"
      data-size="sm"
      onClick={() => setPicked(all ? new Set() : new Set(ids))}
    >
      {all ? "Clear ticks" : "Tick all on this page"}
    </button>
  );
}
