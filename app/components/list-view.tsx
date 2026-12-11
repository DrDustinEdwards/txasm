import { Fragment, useEffect, useRef, type ReactNode } from "react";
import { Form, useNavigate, useNavigation } from "react-router";
import { FilterBar } from "capsomer/react/filter-bar";
import { Field, TextField } from "capsomer/react/field";
import { NativeSelect } from "capsomer/react/select-native";
import { Table } from "capsomer/react/table";
import { Pagination } from "capsomer/react/pagination";
import { BulkBar, useBulkSelection, type BulkBarAction } from "capsomer/react/bulk-bar";
import { Empty } from "capsomer/react/empty";
import { ButtonLink, routerRenderLink } from "capsomer/react/link";
import {
  isNarrowed,
  clearListHref,
  listHref,
  type ListShape,
  type ListState,
  type SortDir,
} from "~/lib/list-query";
import "capsomer/table.css";
import "capsomer/filter-bar.css";
import "capsomer/bulk-bar.css";
import "capsomer/pagination.css";
import "~/styles/admin-lists.css";

/** A noun as it reads in a label: "registrations" is "Registrations". */
const titleCase = (words: string) => words.replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** What queryList returns, as far as the view needs it. */
export interface ListView<T> {
  state: ListState;
  counts: Record<string, Record<string, number>>;
  total: number;
  all: number;
  pageCount: number;
  rows: T[];
}

export interface ListColumn<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Right-aligned, in tabular figures: money and counts. */
  num?: boolean;
  /** The column can be sorted: its key is one of the list's `sorts`. */
  sortable?: boolean;
  /** Left out of a narrow table (1 first, then 2). */
  drop?: 1 | 2;
  /**
   * What a phone keeps of the row, which there is two lines: the name (the first column) and the one `status` pill on
   * the first line, the one `key` figure and the row's action on the second. Every other column is left out.
   */
  phone?: "status" | "key";
}

/**
 * The search and filter bar every admin list shares: one search box, one select for each filter (every choice with its
 * count), the number of rows shown, and Clear filters once the list is narrowed. It writes to the address as you type
 * and choose, so the loader does the work and the back button steps through what you looked at.
 */
function ListBar<T>({
  base,
  spec,
  view,
  label,
  noun,
  searchLabel,
}: {
  base: string;
  spec: ListShape;
  view: ListView<T>;
  /** The bar's name for a screen reader. */
  label: string;
  noun: string;
  searchLabel: string;
}) {
  const { state } = view;
  const navigate = useNavigate();
  if (!spec.search && (spec.filters ?? []).length === 0) return null;
  const narrowed = isNarrowed(state, spec);
  const clear = clearListHref(base, spec, state);
  return (
    <FilterBar
      label={label}
      live
      Form={Form}
      // The address carries only what differs from the list's defaults (no show=all&q=), so it reads and links cleanly.
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const filters = Object.fromEntries(
          (spec.filters ?? []).map((filter) => [
            filter.key,
            String(data.get(filter.key) ?? filter.options[0].value),
          ]),
        );
        void navigate(
          listHref(base, spec, state, { q: String(data.get("q") ?? "").trim(), filters }),
          {
            replace: true,
            preventScrollReset: true,
          },
        );
      }}
      clearHref={narrowed ? clear : null}
      clearLabel="Clear Filters"
      renderLink={({ href, className, children }) =>
        routerRenderLink({ href, className, children })
      }
      count={
        state.q
          ? `${view.total} of ${view.all} ${noun}`
          : `${view.total} ${view.total === 1 ? noun.replace(/s$/, "") : noun}`
      }
      className="list-bar"
    >
      {spec.search ? (
        <TextField
          name="q"
          type="search"
          label={searchLabel}
          labelHidden
          placeholder={searchLabel}
          defaultValue={state.q}
          key={state.q}
          autoComplete="off"
        />
      ) : null}
      {(spec.filters ?? []).map((filter) => (
        <Field key={filter.key} label={filter.label}>
          <NativeSelect
            name={filter.key}
            size="sm"
            defaultValue={state.filters[filter.key]}
            options={filter.options.map((option) => ({
              value: option.value,
              label: `${option.label} (${view.counts[filter.key]?.[option.value] ?? 0})`,
            }))}
          />
        </Field>
      ))}
      {state.sort !== spec.sort.key || state.dir !== spec.sort.dir ? (
        <>
          <input type="hidden" name="sort" value={state.sort} />
          <input type="hidden" name="dir" value={state.dir} />
        </>
      ) : null}
    </FilterBar>
  );
}

function Header({
  column,
  state,
  base,
  spec,
}: {
  column: ListColumn<never>;
  state: ListState;
  base: string;
  spec: ListShape;
}) {
  const navigate = useNavigate();
  const sorted = state.sort === column.key;
  const dir: SortDir = sorted ? state.dir : "asc";
  const next: SortDir = sorted ? (dir === "asc" ? "desc" : "asc") : "asc";
  return (
    <th
      scope="col"
      aria-sort={sorted ? (dir === "asc" ? "ascending" : "descending") : undefined}
      data-num={column.num ? "" : undefined}
      data-drop={column.drop}
    >
      {column.sortable ? (
        <button
          type="button"
          className="cap-table-sort"
          onClick={() =>
            void navigate(listHref(base, spec, state, { sort: column.key, dir: next }))
          }
        >
          {column.header}
          <svg width="10" height="12" viewBox="0 0 10 12" aria-hidden="true">
            <path className="cap-table-sort-up" d="M5 1 9 5H1z" />
            <path className="cap-table-sort-down" d="M5 11 1 7h8z" />
          </svg>
        </button>
      ) : (
        column.header
      )}
    </th>
  );
}

/**
 * One admin list: the bar, the table (real columns, the first the row's name and its link to the detail; sortable
 * headers; a card per row on a phone), the ticks and bulk bar when given, the page links, and the three states a list
 * has: nothing yet (a sentence and the one action that fixes it), nothing matching (with Clear filters) and loading
 * (the table dims while the next page of rows arrives).
 */
export function AdminList<T extends { id: string }>({
  base,
  spec,
  view,
  columns,
  caption,
  noun,
  searchLabel,
  empty,
  rowName,
  rowAction,
  rowDetail,
  selectable,
  foot,
  bulk,
}: {
  base: string;
  spec: ListShape;
  view: ListView<T>;
  columns: readonly ListColumn<T>[];
  /** The table's name for a screen reader, such as "Registrations". */
  caption: string;
  /** Plural, lower case: "registrations". */
  noun: string;
  searchLabel: string;
  /** What shows when the list has no rows at all. */
  empty: ReactNode;
  /** A row's name, for the checkbox's label and the bulk bar's count. */
  rowName: (row: T) => string;
  /** The row's one visible action, and its menu of the rest. */
  rowAction?: (row: T) => ReactNode;
  /** A second line under a row that has something to show (an open assign form), spanning the table. */
  rowDetail?: (row: T) => ReactNode;
  /** Whether a row can be ticked; a row that cannot has no box. */
  selectable?: (row: T) => boolean;
  /** Rows of a table foot (totals), each as many cells as the columns. */
  foot?: ReactNode;
  bulk?: {
    id: string;
    action: string;
    /** The name the ticked ids are posted under; "ids" unless the action reads another. */
    idField?: string;
    /** A choice made for every ticked row (the reviewer), shown in the bar; give its control `form={id}`. */
    choice?: ReactNode;
    actions: readonly BulkBarAction[];
    /** Hidden fields the bulk form posts besides the ticked ids. */
    fields?: Record<string, string>;
  };
}) {
  const navigation = useNavigation();
  const pending = navigation.state === "loading" && navigation.location?.pathname === base;
  const ticks = useBulkSelection(selectable ? view.rows.filter(selectable) : view.rows);
  // Once a bulk post has been answered the ticks have done their work.
  const posted = useRef(false);
  const clearTicks = ticks.clear;
  useEffect(() => {
    if (navigation.state === "submitting" && navigation.formData?.has(bulk?.idField ?? "ids"))
      posted.current = true;
    else if (navigation.state === "idle" && posted.current) {
      posted.current = false;
      clearTicks();
    }
  }, [navigation.state, navigation.formData, clearTicks, bulk?.idField]);
  if (view.all === 0) return <>{empty}</>;
  const { state } = view;
  const clear = clearListHref(base, spec, state);
  return (
    <div className="admin-list" data-pending={pending ? "" : undefined}>
      <ListBar
        base={base}
        spec={spec}
        view={view}
        label={`Find ${titleCase(noun)}`}
        noun={noun}
        searchLabel={searchLabel}
      />
      {view.rows.length === 0 ? (
        <Empty
          kind="no-match"
          title={`No ${noun.replace(/s$/, "")} matches.`}
          action={<ButtonLink to={clear}>Clear Filters</ButtonLink>}
        />
      ) : (
        <Table
          caption={caption}
          captionHidden
          reflow
          className="admin-table"
          tableClassName={bulk ? "has-ticks" : undefined}
        >
          <thead>
            <tr>
              {bulk ? (
                <th scope="col" className="tick-cell">
                  <input
                    type="checkbox"
                    className="cap-check-input"
                    aria-label={`Select Every ${titleCase(noun.replace(/s$/, ""))} on This Page`}
                    checked={ticks.allSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = ticks.someSelected;
                    }}
                    onChange={ticks.toggleAll}
                  />
                </th>
              ) : null}
              {columns.map((column) => (
                <Header
                  key={column.key}
                  column={column as ListColumn<never>}
                  state={state}
                  base={base}
                  spec={spec}
                />
              ))}
              {rowAction ? (
                <th scope="col" className="action-cell">
                  <span className="cap-sr-only">Actions</span>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {view.rows.map((row) => (
              <Fragment key={row.id}>
                <tr data-state={ticks.has(row.id) ? "selected" : undefined}>
                  {bulk ? (
                    <td className="tick-cell" data-label="">
                      {selectable && !selectable(row) ? null : (
                        <input
                          type="checkbox"
                          className="cap-check-input"
                          name={bulk.idField ?? "ids"}
                          value={row.id}
                          form={bulk.id}
                          aria-label={`Select ${rowName(row)}`}
                          checked={ticks.has(row.id)}
                          onChange={() => ticks.toggle(row.id)}
                        />
                      )}
                    </td>
                  ) : null}
                  {columns.map((column, index) => {
                    const cell = {
                      "data-num": column.num ? "" : undefined,
                      "data-drop": column.drop,
                      "data-phone": column.phone,
                      "data-label": column.header,
                    };
                    return index === 0 ? (
                      <th key={column.key} scope="row" {...cell}>
                        {column.cell(row)}
                      </th>
                    ) : (
                      <td key={column.key} {...cell}>
                        {column.cell(row)}
                      </td>
                    );
                  })}
                  {rowAction ? (
                    <td className="action-cell" data-label="">
                      {rowAction(row)}
                    </td>
                  ) : null}
                </tr>
                {rowDetail?.(row) ? (
                  <tr className="detail-row">
                    <td colSpan={columns.length + (bulk ? 1 : 0) + (rowAction ? 1 : 0)}>
                      {rowDetail(row)}
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            ))}
          </tbody>
          {foot ? <tfoot>{foot}</tfoot> : null}
        </Table>
      )}
      <Pagination
        page={state.page}
        pageCount={view.pageCount}
        hrefFor={(n) => listHref(base, spec, state, { page: n })}
        total={view.total}
        perPage={spec.perPage}
        noun={noun}
        renderLink={routerRenderLink as never}
      />
      {bulk ? (
        <>
          <Form method="post" action={bulk.action} id={bulk.id} className="cap-sr-only">
            {Object.entries(bulk.fields ?? {}).map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
          </Form>
          <BulkBar
            items={ticks.ids.map((id) => {
              const row = view.rows.find((r) => r.id === id);
              return { id, label: row ? rowName(row) : id };
            })}
            actions={bulk.actions}
            onClear={ticks.clear}
            total={view.rows.length}
            onSelectAll={ticks.toggleAll}
            form={bulk.id}
            label={`Actions for the Selected ${titleCase(noun)}`}
          >
            {bulk.choice}
          </BulkBar>
        </>
      ) : null}
    </div>
  );
}
