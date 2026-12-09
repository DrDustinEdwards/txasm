import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Panel } from "capsomer/react/panel";
import { Banner } from "capsomer/react/banner";
import { Link } from "capsomer/react/link";
import { Text } from "capsomer/react/text";
import { Pill } from "capsomer/react/status";
import { isActive } from "~/lib/data-access/people-activity";
import "capsomer/disclosure.css";
import "~/styles/admin-pages.css";
import { TextField } from "capsomer/react/field";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import type { Route } from "./+types/admin.people.$id";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { confirmSubmit } from "capsomer/behavior/confirm-dialog";
import { termLabel } from "~/lib/data-access/officers";
import { formatDate } from "capsomer/behavior/time";
import { DATE_MEDIUM } from "~/lib/format";
import { EMAIL_SOURCE_LABELS } from "~/lib/vocab";
import { MeetingsList, MembershipLine, ServedList } from "~/components/person-service";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Person"));
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const detail = await da.people.get(actor, params.id).catch((error) => {
    if (error instanceof Error && error.name === "NotFoundError") {
      throw new Response("Not found", { status: 404 });
    }
    throw error;
  });
  const q = new URL(request.url).searchParams.get("find") ?? "";
  const candidates = q
    ? (await da.people.list(actor, q, 20)).filter((p) => p.id !== params.id)
    : [];
  const merged = new URL(request.url).searchParams.get("merged");
  const { activeMonths } = await da.settings.get();
  return {
    ...detail,
    active: isActive(detail.lastActive, activeMonths),
    activeMonths,
    find: q,
    candidates,
    justMerged: detail.mergedFrom.find((m) => m.id === merged) ?? null,
  };
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const text = (key: string) => String(form.get(key) ?? "");
  try {
    switch (text("intent")) {
      case "update":
        await da.people.update(actor, params.id, {
          displayName: text("displayName"),
          institution: text("institution"),
          orcid: text("orcid"),
          hidden: form.get("hidden") === "on",
        });
        return { ok: "Saved." };
      case "addName":
        await da.people.addName(actor, params.id, text("name"));
        return { ok: "Spelling added." };
      case "merge":
        // This person is folded into the one chosen: it stays as a merged record and can be split again.
        await da.people.merge(actor, text("winnerId"), params.id);
        return redirect(`/admin/people/${text("winnerId")}?merged=${params.id}`);
      case "split":
        await da.people.split(actor, params.id);
        return { ok: "Merge undone." };
    }
  } catch (error) {
    return formError(error);
  }
  return { error: "Unknown action." };
}

export default function AdminPerson({ loaderData }: Route.ComponentProps) {
  const { person, names, emails, officers, awards, mentored, find, candidates } = loaderData;
  const { roles, membership, mergedInto, mergedFrom, justMerged, lastActive, meetings } =
    loaderData;
  const { active, activeMonths } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const submitting = useNavigation().state === "submitting";

  return (
    <AdminPage title={person.displayName} crumbs={[{ label: "People", href: "/admin/people" }]}>
      <FormStatus status={status} />

      {justMerged ? (
        <Banner
          tone="ok"
          actions={
            <Form method="post" action={`/admin/people/${justMerged.id}`}>
              <input type="hidden" name="intent" value="split" />
              <button type="submit" disabled={submitting} className="cap-btn" data-size="sm">
                Undo the merge
              </button>
            </Form>
          }
        >
          Merged {justMerged.displayName} into {person.displayName}.
        </Banner>
      ) : null}

      {mergedInto ? (
        <Banner
          tone="warn"
          actions={
            <Form method="post">
              <input type="hidden" name="intent" value="split" />
              <button type="submit" disabled={submitting} className="cap-btn" data-size="sm">
                Undo the merge
              </button>
            </Form>
          }
        >
          Merged into <Link to={`/admin/people/${mergedInto.id}`}>{mergedInto.displayName}</Link>.
        </Banner>
      ) : null}

      {mergedInto ? null : (
        <Panel title="Details" headingId="details-heading">
          <Stack as={Form} method="post" noValidate>
            <input type="hidden" name="intent" value="update" />
            <div className="cap-grid" data-cols="2">
              <TextField
                id="p-name"
                name="displayName"
                label="Name"
                defaultValue={person.displayName}
              />
              <TextField
                id="p-institution"
                name="institution"
                label="Institution"
                defaultValue={person.institution ?? ""}
              />
              <TextField
                id="p-orcid"
                name="orcid"
                label="ORCID"
                defaultValue={person.orcid ?? ""}
                help="Like 0000-0002-1825-0097."
              />
            </div>
            <label className="cap-check">
              <input type="checkbox" id="p-hidden" name="hidden" defaultChecked={person.hidden} />
              Hidden: no public page for this person
            </label>
            <div className="cap-cluster">
              <button
                type="submit"
                disabled={submitting}
                className="cap-btn"
                data-variant="primary"
              >
                Save
              </button>
            </div>
          </Stack>
        </Panel>
      )}

      <Panel title="Spellings" headingId="names-heading">
        <ul className="divided" aria-label="Spellings">
          {names.map((n) => (
            <li key={n.id} className="row-pad">
              {n.name}
            </li>
          ))}
        </ul>
        {mergedFrom.map((m) => (
          <Stack key={m.id} gap={1}>
            <Text size="small" tone="muted">
              From the merged record <Link to={`/admin/people/${m.id}`}>{m.displayName}</Link>:
            </Text>
            <ul className="divided" aria-label={`Spellings from ${m.displayName}`}>
              {(m.names.length > 0 ? m.names.map((n) => n.name) : [m.displayName]).map((name) => (
                <li key={name} className="row-pad">
                  {name}
                </li>
              ))}
            </ul>
          </Stack>
        ))}
        {mergedInto ? null : (
          <Stack as={Form} method="post" noValidate>
            <input type="hidden" name="intent" value="addName" />
            <TextField id="p-addname" name="name" label="Add another spelling" />
            <div className="cap-cluster">
              <button type="submit" disabled={submitting} className="cap-btn" data-size="sm">
                Add spelling
              </button>
            </div>
          </Stack>
        )}
        {emails.length > 0 ? (
          <ul className="divided" aria-label="Email addresses">
            {emails.map((e) => (
              <li key={e.id} className="row-pad">
                {e.email}{" "}
                <Text as="span" size="small" tone="muted">
                  {EMAIL_SOURCE_LABELS[e.source]}
                  {e.verified ? ", verified" : ""}
                  {e.preferred ? ", preferred" : ""}
                  {e.lastUsedAt
                    ? `, used for the meeting of ${formatDate(e.lastUsedAt, DATE_MEDIUM)}`
                    : ""}
                </Text>
              </li>
            ))}
          </ul>
        ) : null}
      </Panel>

      <Panel title="Membership and Meetings" headingId="service-heading">
        <p>
          <MembershipLine membership={membership} />
        </p>
        <p>
          {lastActive
            ? `Last active: the meeting of ${formatDate(lastActive, DATE_MEDIUM)}.`
            : "Last active: no meeting or address date on record."}{" "}
          <Pill tone={active ? "ok" : "muted"}>{active ? "Active" : "Not active"}</Pill>{" "}
          <Text as="span" size="small" tone="muted">
            Active means within {activeMonths} months (Settings).
          </Text>
        </p>
        {person.slug ? (
          <p>
            Public page:{" "}
            {person.hidden ? (
              "hidden"
            ) : (
              <Link to={`/people/${person.slug}`}>/people/{person.slug}</Link>
            )}
          </p>
        ) : null}
        {roles.length === 0 ? (
          <Text tone="muted">No service at a meeting is linked yet.</Text>
        ) : (
          <ServedList roles={roles} printed />
        )}
      </Panel>

      <Panel title="Meetings" headingId="meetings-heading">
        {meetings.length === 0 ? (
          <Text tone="muted">
            No meeting on record: no registration, accepted abstract, service or imported list.
          </Text>
        ) : (
          <MeetingsList meetings={meetings} />
        )}
        <Text size="small" tone="muted">
          Attending without registering on this site, presenting or serving leaves no record, so a
          meeting can be missing.
        </Text>
      </Panel>

      <Panel title="Where This Person Appears" headingId="rows-heading">
        <ul className="divided" aria-label="Where this person appears">
          {officers.map((o) => (
            <li key={o.id} className="row-pad">
              {o.role ?? "Advisory board"}, {termLabel(o) ?? "dates not recorded"}: printed as{" "}
              {o.name}
              {o.affiliation ? `, ${o.affiliation}` : ""}
            </li>
          ))}
          {awards.map((a) => (
            <li key={a.id} className="row-pad">
              Award {a.year}: printed as {a.personName}
              {a.institution ? `, ${a.institution}` : ""}
            </li>
          ))}
          {mentored.map((a) => (
            <li key={a.id} className="row-pad">
              Mentor of {a.personName} ({a.year}): printed as {a.mentor}
            </li>
          ))}
        </ul>
        {officers.length + awards.length + mentored.length === 0 ? (
          <Text tone="muted">Nothing is linked yet.</Text>
        ) : null}
      </Panel>

      {mergedInto ? null : (
        <Panel title="Merge into Another Person" headingId="merge-heading">
          <Stack gap={3}>
            <Stack as={Form} method="get" role="search">
              <TextField
                id="p-find"
                name="find"
                label="Find the person to keep"
                defaultValue={find}
              />
              <div className="cap-cluster">
                <button type="submit" className="cap-btn" data-size="sm">
                  Find
                </button>
              </div>
            </Stack>
            {candidates.map((c) => (
              <Form key={c.id} method="post">
                <input type="hidden" name="intent" value="merge" />
                <input type="hidden" name="winnerId" value={c.id} />
                <button
                  type="submit"
                  className="cap-btn"
                  onClick={(e) =>
                    confirmSubmit(e, {
                      title: `Merge ${person.displayName} into ${c.displayName}?`,
                      action: "Merge",
                    })
                  }
                >
                  Merge into {c.displayName}
                  {c.institution ? ` (${c.institution})` : ""}
                </button>
              </Form>
            ))}
          </Stack>
        </Panel>
      )}
    </AdminPage>
  );
}
