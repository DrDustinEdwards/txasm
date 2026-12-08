import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Disclosure } from "capsomer/react/disclosure";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { Text, Title } from "capsomer/react/text";
import "capsomer/disclosure.css";
import "~/styles/admin-pages.css";
import { Link, routerRenderLink } from "capsomer/react/link";
import { Pagination, pageEnvelope, pageHref, parsePage } from "capsomer/react/pagination";
import "capsomer/pagination.css";
import { TextField } from "capsomer/react/field";
import { Form, useActionData, useNavigation } from "react-router";
import type { Route } from "./+types/admin.people";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "People"));
}

const PER_PAGE = 50;

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  const total = await da.people.count(actor, q);
  const paging = pageEnvelope(parsePage(url.searchParams.get("page")), PER_PAGE, total);
  return {
    q,
    total,
    page: paging.page,
    pageCount: paging.pageCount,
    people: await da.people.list(actor, q, PER_PAGE, paging.offset),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  try {
    const intent = String(form.get("intent") ?? "");
    if (intent === "match") return { report: await da.people.linkOfficersAndAwardees(actor) };
    if (intent === "matchAuthors") return { report: await da.people.linkAuthors(actor) };
    if (intent === "matchAwards") return { awards: await da.people.linkAwardsToAbstracts(actor) };
    if (intent === "collectEmails") return { emails: await da.people.collectEmails(actor) };
  } catch (error) {
    return formError(error);
  }
  return { error: "Unknown action." };
}

export default function AdminPeople({ loaderData }: Route.ComponentProps) {
  const { q, people, total, page, pageCount } = loaderData;
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const status = useActionStatus(actionData);
  const report = actionData && "report" in actionData ? actionData.report : null;
  const awards = actionData && "awards" in actionData ? actionData.awards : null;
  const emails = actionData && "emails" in actionData ? actionData.emails : null;

  return (
    <div className="form-page cap-stack" data-gap="7">
      <Stack as="header" gap={3}>
        <h1 className="page-title">People</h1>
        <Text tone="muted">
          One record per person, linked beside the names printed on officer rows, awards and
          mentors. Printed names never change.
        </Text>
      </Stack>

      <FormStatus status={status} />

      <Stack as="section" aria-labelledby="people-heading">
        <Title as="h2" size={4} id="people-heading">
          {total.toLocaleString("en-US")} {total === 1 ? "person" : "people"}
          {q ? ` matching "${q}"` : ""}
        </Title>
        <Stack as={Form} method="get" role="search" gap={3}>
          <TextField
            id="people-q"
            name="q"
            label="Search by name or institution"
            defaultValue={q}
          />
          <div className="cap-cluster">
            <button type="submit" className="cap-btn" data-size="sm">
              Search
            </button>
          </div>
        </Stack>
        {people.length === 0 ? (
          q ? (
            <Empty kind="no-match" title="Nobody matches. Try part of a surname." />
          ) : (
            <Empty
              kind="nothing-yet"
              title="No people yet. Open Match names and link records below, then press Match names."
            />
          )
        ) : (
          <ul className="divided" aria-label="People">
            {people.map((p) => (
              <li key={p.id} className="row-pad">
                <div className="cap-spread">
                  <Stack gap={1}>
                    <Link to={`/admin/people/${p.id}`}>
                      <strong>{p.displayName}</strong>
                    </Link>
                    {p.institution ? (
                      <Text as="span" size="small" tone="muted">
                        {p.institution}
                      </Text>
                    ) : null}
                  </Stack>
                  {p.hidden ? <Pill tone="muted">Hidden</Pill> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
        <Pagination
          page={page}
          pageCount={pageCount}
          total={total}
          perPage={PER_PAGE}
          noun="people"
          hrefFor={(n) => pageHref("/admin/people", { q: q || undefined }, n)}
          label="People pages"
          renderLink={routerRenderLink}
        />
      </Stack>

      <Text>
        Names the matching could not decide are kept on their own page:{" "}
        <Link to="/admin/people/review">names to review</Link>.
      </Text>

      <Disclosure
        summary="Match names and link records"
        size="sm"
        marker="triangle"
        defaultOpen={Boolean(report || awards || emails)}
      >
        <Stack gap={6}>
          <Stack as="section" gap={3} aria-labelledby="match-heading">
            <Title as="h3" size={5} id="match-heading">
              Match officers, awardees and mentors
            </Title>
            <Stack as={Form} method="post" gap={4}>
              <input type="hidden" name="intent" value="match" />
              <p className="small">
                Links the same full name at a matching institution to one person. A name that
                appears at different institutions, a near spelling or a middle initial is listed
                below for you to decide, and nothing is linked for it. Running it again is safe.
              </p>
              <button
                type="submit"
                disabled={submitting}
                className="cap-btn"
                data-variant="primary"
              >
                {submitting ? "Matching..." : "Match names"}
              </button>
            </Stack>
            {report ? (
              <Stack gap={3}>
                <p>
                  {report.created} people created, {report.linked} names linked, {report.skipped}{" "}
                  left alone for an initial-only first name, {report.toReview} to review.{" "}
                  {report.toReview > 0 ? <Link to="/admin/people/review">See them all</Link> : null}
                </p>
                <ul className="cap-stack" data-gap="2">
                  {report.suggestions.map((s, i) => (
                    <li key={i} className="small">
                      <strong>{s.names.join(" and ")}</strong> ({s.reason}
                      {s.institutions.length > 0 ? `: ${s.institutions.join("; ")}` : ""})
                    </li>
                  ))}
                </ul>
              </Stack>
            ) : null}
          </Stack>

          <Stack as="section" gap={3} aria-labelledby="authors-heading">
            <Title as="h3" size={5} id="authors-heading">
              Match abstract authors and awards
            </Title>
            <Stack as={Form} method="post" gap={4}>
              <p className="small">
                Authors match the same way, by name and the first institution printed for them.
                Awards then point at the abstract whose author has the winner's name that year.
              </p>
              <div className="cap-cluster">
                <button
                  type="submit"
                  name="intent"
                  value="matchAuthors"
                  disabled={submitting}
                  className="cap-btn"
                >
                  Match authors
                </button>
                <button
                  type="submit"
                  name="intent"
                  value="matchAwards"
                  disabled={submitting}
                  className="cap-btn"
                >
                  Link awards to abstracts
                </button>
                <button
                  type="submit"
                  name="intent"
                  value="collectEmails"
                  disabled={submitting}
                  className="cap-btn"
                >
                  Collect emails for sign-in
                </button>
              </div>
            </Stack>
            {emails ? <p>{emails.onFile} addresses on file for sign-in.</p> : null}
            {awards ? (
              <p>
                {awards.linked} awards linked to their abstract, {awards.ambiguous} matched more
                than one, {awards.unmatched} matched none.
              </p>
            ) : null}
          </Stack>
        </Stack>
      </Disclosure>
    </div>
  );
}
