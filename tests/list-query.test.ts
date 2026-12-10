import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isNarrowed, listHref, queryList, type ListSpec } from "../app/lib/list-query";

interface Row {
  name: string;
  owed: number | null;
  open: boolean;
}
const rows: Row[] = [
  { name: "Cruz", owed: 0, open: true },
  { name: "adams", owed: 300, open: false },
  { name: "Baker", owed: null, open: true },
  { name: "Davis", owed: 100, open: false },
  { name: "Evans", owed: 100, open: true },
];
const spec: ListSpec<Row> = {
  search: (row) => row.name,
  filters: [
    {
      key: "show",
      label: "Show",
      options: [
        { value: "all", label: "Everyone", test: () => true },
        { value: "open", label: "Open", test: (row) => row.open },
      ],
    },
  ],
  sorts: { name: (row) => row.name, owed: (row) => row.owed },
  sort: { key: "name", dir: "asc" },
  perPage: 2,
};
const url = (query = "") => new URL(`https://x.test/list${query}`);
const names = (query: string) => queryList(rows, url(query), spec).rows.map((row) => row.name);

describe("queryList", () => {
  it("sorts by the default column, ignoring case, and pages", () => {
    assert.deepEqual(names(""), ["adams", "Baker"]);
    assert.deepEqual(names("?page=2"), ["Cruz", "Davis"]);
    assert.deepEqual(names("?page=99"), ["Evans"]);
  });
  it("sorts on another column with nothing last in both directions", () => {
    assert.deepEqual(
      queryList(rows, url("?sort=owed&dir=asc&page=1"), { ...spec, perPage: 9 }).rows.map(
        (r) => r.name,
      ),
      ["Cruz", "Davis", "Evans", "adams", "Baker"],
    );
    assert.deepEqual(
      queryList(rows, url("?sort=owed&dir=desc"), { ...spec, perPage: 9 }).rows.map((r) => r.name),
      ["adams", "Davis", "Evans", "Cruz", "Baker"],
    );
  });
  it("reads an unknown sort, filter or direction as the default", () => {
    assert.deepEqual(names("?sort=nope&show=nope&dir=up"), ["adams", "Baker"]);
  });
  it("searches and filters, and counts each choice with the other parts kept", () => {
    const result = queryList(rows, url("?q=a&show=open"), spec);
    assert.deepEqual(
      result.rows.map((row) => row.name),
      ["Baker", "Evans"],
    );
    assert.deepEqual(result.counts.show, { all: 4, open: 2 });
    assert.equal(result.total, 2);
    assert.equal(result.all, 5);
  });
  it("keeps the whole matching list for an export", () => {
    assert.equal(queryList(rows, url("?show=open"), spec).matching.length, 3);
  });
});

describe("listHref", () => {
  const { state } = queryList(rows, url("?q=a&show=open&sort=owed&dir=desc&page=2"), {
    ...spec,
    perPage: 1,
  });
  it("leaves out every default", () => {
    assert.equal(listHref("/l", spec, queryList(rows, url(), spec).state), "/l");
  });
  it("keeps the rest and starts again at page 1 when a part changes", () => {
    assert.equal(listHref("/l", spec, state, { q: "b" }), "/l?q=b&show=open&sort=owed&dir=desc");
    assert.equal(
      listHref("/l", spec, state, { filters: { show: "all" } }),
      "/l?q=a&sort=owed&dir=desc",
    );
    assert.equal(listHref("/l", spec, state, { sort: "name" }), "/l?q=a&show=open");
    assert.equal(
      listHref("/l", spec, state, { page: 3 }),
      "/l?q=a&show=open&sort=owed&dir=desc&page=3",
    );
  });
  it("knows when the list is narrowed", () => {
    assert.equal(isNarrowed(state, spec), true);
    assert.equal(isNarrowed(queryList(rows, url(), spec).state, spec), false);
  });
});
