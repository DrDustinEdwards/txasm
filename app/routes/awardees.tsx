import { spaceSlashes } from "~/lib/format";
import "../styles/awards.css";
import { formatYears } from "~/lib/year-range";
import { Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Form } from "react-router";
import { Link } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { Field } from "capsomer/react/field";
import { FilterBar } from "capsomer/react/filter-bar";
import type { Route } from "./+types/awardees";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { refuseSearchFlood } from "~/lib/rate-limits.server";
import { AwardsHead } from "~/components/awards-head";
import { pageHead, siteNameOf } from "~/lib/site-meta";
import { PAGES } from "~/lib/page-names";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { NativeSelect } from "capsomer/react/select-native";

// A refusal (the search limit) is never stored: only the page itself is the same for every reader.
export const headers: Route.HeadersFunction = ({ errorHeaders }) =>
  errorHeaders ? new Headers() : publicPageHeaders();

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: "/awardees",
    pageType: "CollectionPage",
    name: PAGES.awardees.name,
    description: `Find recipients of ${siteNameOf(matches)} awards. Search by person, institution, mentor, year, or award.`,
  });
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const award = url.searchParams.get("award")?.trim() ?? "";
  const year = url.searchParams.get("year")?.trim() ?? "";
  const institution = url.searchParams.get("institution")?.trim() ?? "";

  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const list = await da.awards.listWithStats();
  const awards = list.map((a) => ({
    slug: a.slug,
    name: a.name,
    firstYear: a.firstYear,
    lastYear: a.lastYear,
  }));

  // With a term or filter, the search. Without one, the latest
  // year's recipients: every year label that starts with the newest year on record ("2026" and "2026-2027").
  const hasQuery = Boolean(q || award || year || institution);
  if (hasQuery) await refuseSearchFlood(env, request);
  const latest = Math.max(0, ...list.map((a) => Number.parseInt(a.lastYear ?? "", 10) || 0));
  const latestLabels = [
    ...new Set(
      list.map((a) => a.lastYear).filter((y): y is string => !!y?.startsWith(String(latest))),
    ),
  ];
  const found = hasQuery
    ? [
        await da.awardRecipients.search(q, {
          awardSlug: award || undefined,
          year: year || undefined,
          institution: institution || undefined,
        }),
      ]
    : await Promise.all(
        latestLabels.map((label) => da.awardRecipients.search("", { year: label })),
      );
  const results = found.flatMap((f) => f.results);
  const more = found.some((f) => f.more);

  return { awards, q, award, year, institution, results, more, hasQuery, latest };
}

export default function Awardees({ loaderData }: Route.ComponentProps) {
  const { awards, q, award, year, institution, results, more, hasQuery, latest } = loaderData;

  return (
    <Stack gap={6}>
      <AwardsHead current="awardees" />

      <div className="aw-search">
        <FilterBar label="Search recipients" Form={Form} applyLabel="Search" applyVariant="primary">
          <Field label="Name, institution, or mentor">
            <input id="q" name="q" type="search" defaultValue={q} className="cap-input" />
          </Field>
          <Field label="Award">
            <NativeSelect
              id="award"
              name="award"
              defaultValue={award}
              options={[
                { value: "", label: "All awards" },
                ...awards.map((a) => ({ value: a.slug, label: a.name })),
              ]}
            />
          </Field>
          <Field label="Year">
            <input
              id="year"
              name="year"
              type="text"
              defaultValue={year}
              placeholder="2025 or 2025-26"
              className="cap-input"
            />
          </Field>
          <Field label="Institution">
            <input
              id="institution"
              name="institution"
              type="text"
              defaultValue={institution}
              className="cap-input"
            />
          </Field>
        </FilterBar>
      </div>

      <section aria-labelledby="results-title">
        <Stack gap={3}>
          <Title as="h2" size={4} id="results-title">
            {!hasQuery
              ? `${latest} Recipients`
              : more
                ? `First ${results.length} Results`
                : `${results.length} ${results.length === 1 ? "Result" : "Results"}`}
          </Title>
          {results.length === 0 ? (
            <Empty kind={hasQuery ? "no-match" : "nothing-yet"} title="No recipients match." />
          ) : (
            <ul className="aw-people aw-hits">
              {results.map((r) => (
                <li key={r.id}>
                  {/* The spaces keep the parts apart in the Markdown copy, which reads no CSS. */}
                  <span className="aw-who">{r.personName}</span>{" "}
                  <span className="aw-where">{spaceSlashes(r.institution)}</span>{" "}
                  <span>
                    <Link to={`/awards/${r.awardSlug}`}>{r.awardName}</Link>, {formatYears(r.year)}
                    {r.placement ? `, ${r.placement}` : ""}
                  </span>{" "}
                  <span className="aw-with">
                    {r.mentor ? <>Mentor: {spaceSlashes(r.mentor)}</> : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Stack>
      </section>
    </Stack>
  );
}
