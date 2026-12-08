import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Disclosure } from "capsomer/react/disclosure";
import { ButtonLink, Link } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { Text } from "capsomer/react/text";
import { formatDate } from "capsomer/behavior/time";
import { DATE_MEDIUM } from "~/lib/format";
import { Form, useActionData, useNavigation } from "react-router";
import type { Route } from "./+types/admin.members";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { formError } from "~/lib/form.server";
import { MEMBERSHIP_KIND_LABELS } from "~/lib/vocab";
import "capsomer/disclosure.css";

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
        <Text size="small" tone="muted">
          A member is someone whose registration for a meeting is paid or has no charge, or who paid
          dues. A registration gives membership until one year after the meeting ends.
        </Text>
        <div className="cap-spread">
          <nav aria-label="Show" className="cap-cluster filter-links">
            <Link to="/admin/members" aria-current={lapsed ? undefined : "page"}>
              Current
            </Link>
            <Link to="/admin/members?show=lapsed" aria-current={lapsed ? "page" : undefined}>
              Lapsed
            </Link>
          </nav>
          <ButtonLink to={`/admin/members/export${query}`} size="sm" reloadDocument>
            Download spreadsheet
          </ButtonLink>
        </div>
      </Stack>

      <FormStatus status={status} />

      <Stack as="section" gap={2} aria-labelledby="members-heading">
        <h2 id="members-heading" className="subsection-title">
          {members.length} {lapsed ? "lapsed" : "current"}{" "}
          {members.length === 1 ? "member" : "members"}
        </h2>
        {members.length === 0 ? (
          <Empty
            kind="nothing-yet"
            title={lapsed ? "No memberships have lapsed." : "No current members yet."}
          />
        ) : (
          <ul className="divided">
            {members.map((m) => (
              <li key={m.personId} className="cap-spread row-pad">
                <Stack gap={1}>
                  <Link to={`/admin/people/${m.personId}`}>
                    <strong>{m.name}</strong>
                  </Link>
                  {m.institution || m.email ? (
                    <Text as="span" size="small" tone="muted">
                      {[m.institution, m.email].filter(Boolean).join(" \u00b7 ")}
                    </Text>
                  ) : null}
                  <Text as="span" size="small" tone="muted">
                    {MEMBERSHIP_KIND_LABELS[m.kind]}
                    {m.meeting ? `: ${m.meeting}` : ""}
                  </Text>
                </Stack>
                <Pill tone={lapsed ? "muted" : "ok"}>
                  {lapsed ? "Ended" : "Until"} {formatDate(m.endsAt, DATE_MEDIUM)}
                </Pill>
              </li>
            ))}
          </ul>
        )}
      </Stack>

      <Disclosure summary="Rebuild memberships from registrations" variant="card" marker="triangle">
        <Stack as={Form} method="post" gap={4}>
          <Text size="small">
            Writes each membership again from the registrations: paid and no-charge ones give
            membership, canceled and refunded ones do not. Use it once to cover registrations made
            before memberships existed, or after changing a meeting&apos;s end date. Running it
            again is safe.
          </Text>
          <div>
            <button type="submit" disabled={submitting} className="cap-btn">
              {submitting ? "Rebuilding..." : "Rebuild memberships"}
            </button>
          </div>
        </Stack>
      </Disclosure>
    </Stack>
  );
}
