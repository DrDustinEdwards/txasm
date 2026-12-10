/**
 * The one way an admin list reads its address: a search box (`q`), any number of single-choice filters (each its own
 * parameter), a sort (`sort`, `dir`) and a page (`page`). The loader hands every row to queryList, which filters,
 * counts, sorts and pages them, so the address is the whole state of the list: it can be linked to, survives a reload
 * and works with the back button. A value that is not one of the list's own is read as the default, so a hand-edited
 * address never breaks the page. The default of each part is left out of the address.
 */

interface ListOption<T> {
  value: string;
  label: string;
  /** Whether a row belongs under this choice. The first option of a filter is its default and is usually "all". */
  test: (row: T) => boolean;
}

export interface ListFilter<T> {
  /** The address parameter, and the select's name. */
  key: string;
  label: string;
  options: readonly [ListOption<T>, ...ListOption<T>[]];
}

export type SortValue = string | number | null;
export type SortDir = "asc" | "desc";

/**
 * What a list's page and address need to know: its filters and their choices, its sortable columns and the defaults.
 * A list worked out in the browser's loader (queryList) adds the functions; a list worked out in SQL (a long list, paged
 * by the database) states only this shape, and its data-access function reads the same address with readListState.
 */
export interface ListShape {
  search?: unknown;
  filters?: readonly {
    key: string;
    label: string;
    options: readonly { value: string; label: string }[];
  }[];
  sorts: Record<string, unknown>;
  sort: { key: string; dir: SortDir };
  perPage: number;
}

export interface ListSpec<T> extends ListShape {
  /** The text a search looks in. Left out, the list has no search box. */
  search?: (row: T) => string;
  filters?: readonly ListFilter<T>[];
  /** The columns that can be sorted, each by the value it is ordered on. Text is compared by letters, numbers by size, nothing last. */
  sorts: Record<string, (row: T) => SortValue>;
  sort: { key: string; dir: SortDir };
  perPage: number;
}

export interface ListState {
  q: string;
  filters: Record<string, string>;
  sort: string;
  dir: SortDir;
  page: number;
}

const SEARCH_LIMIT = 80;

export function readListState(url: URL, spec: ListShape): ListState {
  const get = (name: string) => url.searchParams.get(name);
  const filters: Record<string, string> = {};
  for (const filter of spec.filters ?? []) {
    const asked = get(filter.key);
    filters[filter.key] =
      filter.options.find((option) => option.value === asked)?.value ?? filter.options[0].value;
  }
  const sort =
    get("sort") && spec.sorts[get("sort") as string] ? (get("sort") as string) : spec.sort.key;
  const dirAsked = get("dir");
  const dir: SortDir =
    sort === spec.sort.key && !dirAsked
      ? spec.sort.dir
      : dirAsked === "desc"
        ? "desc"
        : dirAsked === "asc"
          ? "asc"
          : sort === spec.sort.key
            ? spec.sort.dir
            : "asc";
  const page = Math.max(1, Math.floor(Number(get("page"))) || 1);
  return { q: (get("q") ?? "").trim().slice(0, SEARCH_LIMIT), filters, sort, dir, page };
}

/** Whether the list shows less than everything: a search, or a filter off its default. */
export function isNarrowed(state: ListState, spec: ListShape) {
  return (
    state.q !== "" ||
    (spec.filters ?? []).some((filter) => state.filters[filter.key] !== filter.options[0].value)
  );
}

function compare(a: SortValue, b: SortValue) {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "en", { sensitivity: "base", numeric: true });
}

/** The address of the list with some of its parts changed (a changed filter or sort starts again at page 1). */
// The address with the search and every filter back to their defaults; the sort stays.
export function clearListHref(base: string, spec: ListShape, state: ListState) {
  return listHref(base, spec, state, {
    q: "",
    filters: Object.fromEntries((spec.filters ?? []).map((f) => [f.key, f.options[0].value])),
  });
}

export function listHref(
  base: string,
  spec: ListShape,
  state: ListState,
  change: Partial<{
    q: string;
    filters: Record<string, string>;
    sort: string;
    dir: SortDir;
    page: number;
  }> = {},
) {
  const params = new URLSearchParams();
  const q = change.q ?? state.q;
  if (q) params.set("q", q);
  for (const filter of spec.filters ?? []) {
    const value = change.filters?.[filter.key] ?? state.filters[filter.key];
    if (value !== filter.options[0].value) params.set(filter.key, value);
  }
  const sort = change.sort ?? state.sort;
  const dir = change.dir ?? (change.sort && change.sort !== state.sort ? "asc" : state.dir);
  if (sort !== spec.sort.key || dir !== spec.sort.dir) {
    params.set("sort", sort);
    params.set("dir", dir);
  }
  const moved = change.q !== undefined || change.filters || change.sort;
  const page = change.page ?? (moved ? 1 : state.page);
  if (page > 1) params.set("page", String(page));
  const text = params.toString();
  return text ? `${base}?${text}` : base;
}

export function queryList<T>(items: readonly T[], url: URL, spec: ListSpec<T>) {
  const state = readListState(url, spec);
  const needle = state.q.toLowerCase();
  const searched =
    spec.search && needle
      ? items.filter((row) =>
          (spec.search as (row: T) => string)(row).toLowerCase().includes(needle),
        )
      : items;
  const filters = spec.filters ?? [];
  const chosen = (filter: ListFilter<T>) =>
    filter.options.find((option) => option.value === state.filters[filter.key]) ??
    filter.options[0];
  // A choice's count is what the list would show with it picked, the search and the other filters kept.
  const counts: Record<string, Record<string, number>> = {};
  for (const filter of filters) {
    const others = filters.filter((other) => other !== filter);
    const pool = searched.filter((row) => others.every((other) => chosen(other).test(row)));
    counts[filter.key] = Object.fromEntries(
      filter.options.map((option) => [option.value, pool.filter(option.test).length]),
    );
  }
  const matching = searched.filter((row) => filters.every((filter) => chosen(filter).test(row)));
  const by = spec.sorts[state.sort] ?? spec.sorts[spec.sort.key];
  const sign = state.dir === "desc" ? -1 : 1;
  const sorted = matching
    .map((row, index) => ({ row, index, key: by(row) }))
    .sort((a, b) => {
      // Nothing is last whichever way it runs.
      if ((a.key === null) !== (b.key === null)) return a.key === null ? 1 : -1;
      return sign * compare(a.key, b.key) || a.index - b.index;
    })
    .map((entry) => entry.row);
  const pageCount = Math.max(1, Math.ceil(sorted.length / spec.perPage));
  const page = Math.min(state.page, pageCount);
  return {
    state: { ...state, page },
    counts,
    total: sorted.length,
    all: items.length,
    pageCount,
    rows: sorted.slice((page - 1) * spec.perPage, page * spec.perPage),
    /** Every matching row, for an export of what the list shows. */
    matching: sorted,
  };
}

/**
 * A short, fixed table (a handful of judges, a meeting's cities): the shared table's look with no search, no filters,
 * no sorting and no paging. The caller puts the rows in order; this is the view of them.
 */
export const PLAIN_SPEC = {
  sorts: { order: true },
  sort: { key: "order", dir: "asc" },
  perPage: Number.MAX_SAFE_INTEGER,
} as const satisfies ListShape;

export function plainView<T>(rows: T[]) {
  const state: ListState = { q: "", filters: {}, sort: "order", dir: "asc", page: 1 };
  return { state, counts: {}, total: rows.length, all: rows.length, pageCount: 1, rows };
}
