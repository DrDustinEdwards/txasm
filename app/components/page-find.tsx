import type { ReactNode } from "react";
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
