import { useEffect, useRef, useState, type ReactNode } from "react";
import { pageEnvelope, pageHref, parsePage } from "capsomer/react/pagination";
import { Form } from "react-router";
import { Stack } from "capsomer/react/stack";
import { Link } from "capsomer/react/link";
import { Text } from "capsomer/react/text";
import { NativeSelect, type SelectOption } from "capsomer/react/select-native";
import { useSending } from "./intent-form";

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

/**
 * A find list's loader half: the find box (`q`) and filter (`show`) read from the address, each filter's count and its
 * list taken from the same predicate (so a tab's number always matches its rows), and the page of rows to show.
 */
export function findList<T, S extends string>(
  items: readonly T[],
  url: URL,
  options: {
    shows: readonly [S, ...S[]];
    keep: Record<S, (item: T) => boolean>;
    text: (item: T) => string;
    perPage: number;
  },
) {
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
  const show =
    options.shows.find((known) => known === url.searchParams.get("show")) ?? options.shows[0];
  const counts = Object.fromEntries(
    options.shows.map((key) => [key, items.filter(options.keep[key]).length]),
  ) as Record<S, number>;
  const needle = q.toLowerCase();
  const matching = items.filter(
    (item) =>
      options.keep[show](item) && (!needle || options.text(item).toLowerCase().includes(needle)),
  );
  const paging = pageEnvelope(
    parsePage(url.searchParams.get("page")),
    options.perPage,
    matching.length,
  );
  return {
    q,
    show,
    counts,
    rows: matching.slice(paging.offset, paging.offset + options.perPage),
    page: paging.page,
    pageCount: paging.pageCount,
    total: matching.length,
  };
}

/**
 * The bar over a ticked list that acts on every ticked row at once: how many are ticked, one choice (the reviewer, the
 * presentation type), the button, and Tick all. The ticks are cleared once its post has gone, and focus moves to the
 * count, so the page says what is ticked now.
 */
export function TickBar({
  id,
  intent,
  label,
  ids,
  picked,
  setPicked,
  choice,
  submit,
}: {
  id: string;
  intent: string;
  label: string;
  ids: readonly string[];
  picked: ReadonlySet<string>;
  setPicked: (next: ReadonlySet<string>) => void;
  choice: {
    name: string;
    label: string;
    options: SelectOption[];
    defaultValue?: string;
    placeholder?: string;
  };
  submit: string;
}) {
  const sending = useSending(intent);
  const count = useRef<HTMLSpanElement>(null);
  const [wasSending, setWasSending] = useState(false);
  const [sent, setSent] = useState(0);
  if (sending !== wasSending) {
    setWasSending(sending);
    if (!sending) {
      setPicked(new Set());
      setSent(sent + 1);
    }
  }
  useEffect(() => {
    if (sent > 0) count.current?.focus();
  }, [sent]);
  const tickedHere = ids.filter((rowId) => picked.has(rowId)).length;
  return (
    <Form method="post" id={id} className="tick-bar cap-cluster" aria-label={label}>
      <input type="hidden" name="intent" value={intent} />
      <Text as="span" size="small" role="status" tabIndex={-1} ref={count}>
        {tickedHere} ticked
      </Text>
      <NativeSelect
        name={choice.name}
        aria-label={choice.label}
        size="sm"
        required
        defaultValue={choice.defaultValue ?? ""}
        options={
          choice.placeholder
            ? [{ value: "", label: choice.placeholder, disabled: true }, ...choice.options]
            : choice.options
        }
      />
      <button
        type="submit"
        disabled={sending || tickedHere === 0}
        className="cap-btn"
        data-variant="primary"
        data-size="sm"
      >
        {submit}
      </button>
      <TickAll ids={ids} picked={picked} setPicked={setPicked} />
    </Form>
  );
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
