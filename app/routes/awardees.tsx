import "../styles/awards.css";
import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Form } from "react-router";
import { Panel } from "capsomer/react/panel";
import { Link } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { Field } from "capsomer/react/field";
import { FilterBar } from "capsomer/react/filter-bar";
import type { Route } from "./+types/awardees";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { AwardIndex } from "~/components/award-index";
import { pageHead } from "~/lib/site-meta";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";

export const headers = () => publicPageHeaders();

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: "/awardees",
    pageType: "CollectionPage",
    name: "Award recipients",
    description:
      "Find recipients of Texas Branch ASM awards. Search by person, institution, mentor, year, or award.",
  });
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const award = url.searchParams.get("award")?.trim() ?? "";
  const year = url.searchParams.get("year")?.trim() ?? "";
  const institution = url.searchParams.get("institution")?.trim() ?? "";

  const da = getDataAccess(context.get(cloudflareContext).env);
  const list = await da.awards.listWithStats();
  const awards = list.map((a) => ({
    slug: a.slug,
    name: a.name,
    recipientCount: a.recipientCount,
    firstYear: a.firstYear,
    lastYear: a.lastYear,
  }));

  // Search runs only once a term or filter is present. Same parameterized
  // data-access call the /api/awards-search JSON endpoint uses.
  const hasQuery = Boolean(q || award || year || institution);
  const results = hasQuery
    ? await da.awardRecipients.search(q, {
        awardSlug: award || undefined,
        year: year || undefined,
        institution: institution || undefined,
      })
    : null;

  return { awards, q, award, year, institution, results };
}

export default function Awardees({ loaderData }: Route.ComponentProps) {
  const { awards, q, award, year, institution, results } = loaderData;

  return (
    <Stack gap={6}>
      <Stack as="header" gap={3}>
        <Title as="h1" size={2}>
          Award recipients
        </Title>
        <Text className="aw-lead">
          Search everyone who has received a Texas Branch award. To see what an award honors, or to
          nominate someone, go to <Link to="/awards">all awards</Link>.
        </Text>
      </Stack>

      <div className="aw-search">
        <Panel>
          <FilterBar
            label="Search recipients"
            Form={Form}
            applyLabel="Search"
            applyVariant="primary"
          >
            <Field label="Name, institution or mentor">
              <input id="q" name="q" type="search" defaultValue={q} className="cap-input" />
            </Field>
            <Field label="Award">
              <select id="award" name="award" defaultValue={award} className="cap-select">
                <option value="">All awards</option>
                {awards.map((a) => (
                  <option key={a.slug} value={a.slug}>
                    {a.name}
                  </option>
                ))}
              </select>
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
        </Panel>
      </div>

      {results ? (
        <section aria-labelledby="results-title">
          <Stack gap={3}>
            <Title as="h2" size={4} id="results-title">
              {results.length === 200
                ? "First 200 results"
                : `${results.length} ${results.length === 1 ? "result" : "results"}`}
            </Title>
            {results.length === 0 ? (
              <Empty
                kind="nothing-yet"
                title="No recipients match. Try fewer words or one filter."
              />
            ) : (
              <ul className="aw-index">
                {results.map((r) => (
                  <li key={r.id} className="aw-search-hit">
                    <span>
                      <strong>{r.personName}</strong>
                      {r.institution ? <span className="aw-where">, {r.institution}</span> : null}
                    </span>
                    <span className="aw-index-facts">
                      <Link to={`/awards/${r.awardSlug}`}>{r.awardName}</Link>, {r.year}
                      {r.placement ? `, ${r.placement}` : ""}
                      {r.mentor ? `. Mentor: ${r.mentor}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Stack>
        </section>
      ) : (
        <section aria-labelledby="browse-title">
          <Stack gap={3}>
            <Title as="h2" size={4} id="browse-title">
              Or browse an award's recipients
            </Title>
            <AwardIndex awards={awards} />
          </Stack>
        </section>
      )}
    </Stack>
  );
}
