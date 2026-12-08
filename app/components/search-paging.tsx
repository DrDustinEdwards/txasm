import type { PublicAbstractSearchPage } from "~/lib/data-access/public-abstracts";

// The paging of a search result page: which results this page holds out of how many, and the links to the page before
// and after, which keep every other query parameter. Plain links, so paging works without script.
export interface SearchPaging {
  total: number;
  page: number;
  pages: number;
  from: number; // 1-based number of the first result on this page
  to: number;
  previousHref: string | null;
  nextHref: string | null;
}

export function searchPaging(url: URL, found: PublicAbstractSearchPage): SearchPaging {
  const pages = Math.max(1, Math.ceil(found.total / found.pageSize));
  const href = (page: number) => {
    const next = new URL(url);
    if (page <= 1) next.searchParams.delete("page");
    else next.searchParams.set("page", String(page));
    return `${next.pathname}${next.search}`;
  };
  return {
    total: found.total,
    page: found.page,
    pages,
    from: found.total === 0 ? 0 : (found.page - 1) * found.pageSize + 1,
    to: (found.page - 1) * found.pageSize + found.results.length,
    previousHref: found.page > 1 ? href(found.page - 1) : null,
    nextHref: found.page < pages ? href(found.page + 1) : null,
  };
}

export function SearchCount({ paging }: { paging: SearchPaging }) {
  if (paging.total <= paging.to - paging.from + 1 && paging.page === 1) {
    return `${paging.total} ${paging.total === 1 ? "result" : "results"}`;
  }
  return `${paging.from} to ${paging.to} of ${paging.total} results`;
}

export function SearchPager({ paging }: { paging: SearchPaging }) {
  if (!paging.previousHref && !paging.nextHref) return null;
  return (
    <nav aria-label="Search result pages" className="cap-cluster">
      {paging.previousHref ? <a href={paging.previousHref}>Previous</a> : null}
      <span>
        Page {paging.page} of {paging.pages}
      </span>
      {paging.nextHref ? <a href={paging.nextHref}>Next</a> : null}
    </nav>
  );
}
