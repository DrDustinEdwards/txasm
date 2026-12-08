import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Panel } from "capsomer/react/panel";
import { Link } from "capsomer/react/link";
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

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return { q, people: await da.people.list(actor, q, 200) };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  try {
    if (String(form.get("intent") ?? "") === "match") {
      return { report: await da.people.linkOfficersAndAwardees(actor) };
    }
  } catch (error) {
    return formError(error);
  }
  return { error: "Unknown action." };
}

export default function AdminPeople({ loaderData }: Route.ComponentProps) {
  const { q, people } = loaderData;
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const status = useActionStatus(actionData);
  const report = actionData && "report" in actionData ? actionData.report : null;

  return (
    <div className="form-page cap-stack" data-gap="7">
      <Stack as="header" gap={3}>
        <h1 className="page-title">People</h1>
        <p className="cap-muted">
          One record per person, linked beside the names printed on officer rows, awards and
          mentors. Printed names never change.
        </p>
      </Stack>

      <FormStatus status={status} />

      <Panel title="Match officers, awardees and mentors" headingId="match-heading">
        <Stack as={Form} method="post" gap={4}>
          <input type="hidden" name="intent" value="match" />
          <p className="small">
            Links the same full name at a matching institution to one person. A name that appears at
            different institutions, a near spelling or a middle initial is listed below for you to
            decide, and nothing is linked for it. Running it again is safe.
          </p>
          <button type="submit" disabled={submitting} className="cap-btn" data-variant="primary">
            {submitting ? "Matching..." : "Match names"}
          </button>
        </Stack>
        {report ? (
          <Stack gap={3}>
            <p>
              {report.created} people created, {report.linked} names linked,{" "}
              {report.suggestions.length} to review.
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
      </Panel>

      <Stack as="section" aria-labelledby="people-heading">
        <h2 id="people-heading" className="subsection-title">
          {people.length} {people.length === 1 ? "person" : "people"}
          {q ? ` matching "${q}"` : ""}
        </h2>
        <Stack as={Form} method="get" role="search" gap={3}>
          <TextField
            id="people-q"
            name="q"
            label="Search by name or institution"
            defaultValue={q}
          />
          <button type="submit" className="cap-btn">
            Search
          </button>
        </Stack>
        <Stack as="ul" gap={3}>
          {people.map((p) => (
            <li key={p.id} className="cap-panel">
              <div className="cap-panel-body">
                <Link to={`/admin/people/${p.id}`}>{p.displayName}</Link>
                {p.institution ? <span className="small cap-muted"> · {p.institution}</span> : null}
                {p.hidden ? <span className="small"> · hidden</span> : null}
              </div>
            </li>
          ))}
        </Stack>
      </Stack>
    </div>
  );
}
