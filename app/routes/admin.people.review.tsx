import { Stack } from "capsomer/react/stack";
import { Empty } from "capsomer/react/empty";
import { Link, routerRenderLink } from "capsomer/react/link";
import { Pagination, pageEnvelope, pageHref, parsePage } from "capsomer/react/pagination";
import { Text, Title } from "capsomer/react/text";
import "capsomer/pagination.css";
import "~/styles/admin-pages.css";
import type { Route } from "./+types/admin.people.review";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Names to review"));
}

const PER_PAGE = 40;

// The names the matching left alone, listed whenever an admin asks, not only in the answer to the run that found them.
export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const { officers, authors } = await da.people.listToReview(actor);
  const all = [
    ...officers.suggestions.map((s) => ({ ...s, source: "Officers, awards and mentors" })),
    ...authors.suggestions.map((s) => ({ ...s, source: "Abstract authors" })),
  ];
  const paging = pageEnvelope(
    parsePage(new URL(request.url).searchParams.get("page")),
    PER_PAGE,
    all.length,
  );
  return {
    total: all.length,
    page: paging.page,
    pageCount: paging.pageCount,
    rows: all.slice(paging.offset, paging.offset + PER_PAGE),
  };
}

export default function NamesToReview({ loaderData }: Route.ComponentProps) {
  const { rows, total, page, pageCount } = loaderData;
  return (
    <div className="form-page cap-stack" data-gap="6">
      <Stack as="header" gap={3}>
        <Link to="/admin/people">All people</Link>
        <h1 className="page-title">Names to review</h1>
        <Text tone="muted">
          Names that look like the same person but were not linked on their own: the same name at
          different institutions, a middle initial or a near spelling. Open each person, and merge
          the records if they are one person.
        </Text>
      </Stack>
      {rows.length === 0 ? (
        <Empty kind="nothing-yet" title="Nothing to review. Run the matching to look again." />
      ) : (
        <Stack gap={4}>
          <Title as="h2" size={4}>
            {total.toLocaleString("en-US")} to review
          </Title>
          <ul className="divided" aria-label="Names to review">
            {rows.map((row, i) => (
              <li key={`${page}-${i}`} className="row-pad">
                <Stack gap={1}>
                  <strong>{row.names.join(" and ")}</strong>
                  <Text as="span" size="small" tone="muted">
                    {row.source}. {row.reason}
                    {row.institutions.length > 0 ? `: ${row.institutions.join("; ")}` : ""}
                  </Text>
                  <Link to={`/admin/people?q=${encodeURIComponent(row.names[0] ?? "")}`}>
                    Find {row.names[0]}
                  </Link>
                </Stack>
              </li>
            ))}
          </ul>
          <Pagination
            page={page}
            pageCount={pageCount}
            total={total}
            perPage={PER_PAGE}
            noun="names"
            hrefFor={(n) => pageHref("/admin/people/review", {}, n)}
            label="Review pages"
            renderLink={routerRenderLink}
          />
        </Stack>
      )}
    </div>
  );
}
