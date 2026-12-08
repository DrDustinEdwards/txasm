import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Panel } from "capsomer/react/panel";
import { Link } from "capsomer/react/link";
import { Table } from "capsomer/react/table";
import { formatDate } from "capsomer/behavior/time";
import { Form, useActionData, useNavigation } from "react-router";
import type { Route } from "./+types/admin.members";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { formError } from "~/lib/form.server";
import { MEMBERSHIP_KIND_LABELS } from "~/lib/vocab";
import "capsomer/table.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Members"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const lapsed = new URL(request.url).searchParams.get("show") === "lapsed";
  return { lapsed, members: await da.memberships.list(actor, { lapsed }) };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  try {
    const { written, peopleCreated } = await da.memberships.rebuild(actor);
    return { ok: `${written} memberships written, ${peopleCreated} people added.` };
  } catch (error) {
    return formError(error);
  }
}

export default function AdminMembers({ loaderData }: Route.ComponentProps) {
  const { lapsed, members } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const submitting = useNavigation().state === "submitting";
  const query = lapsed ? "?show=lapsed" : "";

  return (
    <Stack gap={7}>
      <Stack as="header" gap={3}>
        <h1 className="page-title">Members</h1>
        <p className="cap-muted">
          A member is someone who registered for a meeting or paid dues. Registering gives
          membership until one year after the meeting ends.
        </p>
        <p>
          {lapsed ? (
            <Link to="/admin/members" className="strong">
              Show current members
            </Link>
          ) : (
            <Link to="/admin/members?show=lapsed" className="strong">
              Show lapsed members
            </Link>
          )}{" "}
          <span aria-hidden="true">|</span>{" "}
          <Link to={`/admin/members/export${query}`} className="strong" reloadDocument>
            Download spreadsheet
          </Link>
        </p>
      </Stack>

      <FormStatus status={status} />

      <Stack as="section" gap={4} aria-labelledby="members-heading">
        <h2 id="members-heading" className="subsection-title">
          {members.length} {lapsed ? "lapsed" : "current"}{" "}
          {members.length === 1 ? "member" : "members"}
        </h2>
        {members.length === 0 ? (
          <p>{lapsed ? "No memberships have lapsed." : "No current members yet."}</p>
        ) : (
          <Table caption={lapsed ? "Lapsed members" : "Current members"} captionHidden>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Institution</th>
                <th scope="col">Email</th>
                <th scope="col">Became a member</th>
                <th scope="col">{lapsed ? "Ended" : "Until"}</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.personId}>
                  <td>
                    <Link to={`/admin/people/${m.personId}`}>{m.name}</Link>
                  </td>
                  <td>{m.institution}</td>
                  <td>{m.email}</td>
                  <td>
                    {MEMBERSHIP_KIND_LABELS[m.kind]}
                    {m.meeting ? `: ${m.meeting}` : ""}
                  </td>
                  <td>{formatDate(m.endsAt, { style: "medium" })}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Stack>

      <Panel title="Rebuild memberships from registrations" headingId="rebuild-heading">
        <Stack as={Form} method="post" gap={4}>
          <p className="small">
            Writes each membership again from the registrations: paid and no-charge ones give
            membership, cancelled and refunded ones do not. Use it once to cover registrations made
            before memberships existed, or after changing a meeting's end date. Running it again is
            safe.
          </p>
          <button type="submit" disabled={submitting} className="cap-btn">
            {submitting ? "Rebuilding..." : "Rebuild memberships"}
          </button>
        </Stack>
      </Panel>
    </Stack>
  );
}
