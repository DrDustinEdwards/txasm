import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Panel } from "capsomer/react/panel";
import { Link } from "capsomer/react/link";
import { Field, TextField } from "capsomer/react/field";
import { Form, redirect, useActionData, useNavigation } from "react-router";
import type { Route } from "./+types/admin.people.$id";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { confirmSubmit } from "capsomer/behavior/confirm-dialog";
import { termLabel } from "~/lib/data-access/officers";
import { MembershipLine, ServedList } from "~/components/person-service";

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
  return { ...detail, find: q, candidates };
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
        return redirect(`/admin/people/${text("winnerId")}`);
      case "split":
        await da.people.split(actor, params.id);
        return { ok: "Split. Rows with this person's own spellings point at them again." };
    }
  } catch (error) {
    return formError(error);
  }
  return { error: "Unknown action." };
}

export default function AdminPerson({ loaderData }: Route.ComponentProps) {
  const { person, names, emails, officers, awards, mentored, find, candidates } = loaderData;
  const { roles, membership } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const submitting = useNavigation().state === "submitting";

  return (
    <div className="form-page cap-stack" data-gap="7">
      <Stack as="header" gap={3}>
        <p>
          <Link to="/admin/people">All people</Link>
        </p>
        <h1 className="page-title">{person.displayName}</h1>
        {person.mergedIntoId ? (
          <p className="cap-muted">
            Merged into <Link to={`/admin/people/${person.mergedIntoId}`}>another person</Link>.
          </p>
        ) : null}
      </Stack>

      <FormStatus status={status} />

      <Panel title="Details" headingId="details-heading">
        <Stack as={Form} method="post" noValidate>
          <input type="hidden" name="intent" value="update" />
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
            help="Like 0000-0002-1825-0097. Optional."
          />
          <Field label="Hidden" id="p-hidden" help="A hidden person gets no public page.">
            <input type="checkbox" id="p-hidden" name="hidden" defaultChecked={person.hidden} />
          </Field>
          <button type="submit" disabled={submitting} className="cap-btn" data-variant="primary">
            Save
          </button>
        </Stack>
      </Panel>

      <Panel title="Spellings" headingId="names-heading">
        <ul className="cap-stack" data-gap="2">
          {names.map((n) => (
            <li key={n.id}>{n.name}</li>
          ))}
        </ul>
        <Stack as={Form} method="post" noValidate>
          <input type="hidden" name="intent" value="addName" />
          <TextField id="p-addname" name="name" label="Add another spelling" />
          <button type="submit" disabled={submitting} className="cap-btn">
            Add
          </button>
        </Stack>
        {emails.length > 0 ? (
          <p className="small cap-muted">Emails on file: {emails.map((e) => e.email).join(", ")}</p>
        ) : null}
      </Panel>

      <Panel title="Membership and meetings" headingId="service-heading">
        <p>
          <MembershipLine membership={membership} />
        </p>
        {roles.length === 0 ? (
          <p className="cap-muted">No service at a meeting is linked yet.</p>
        ) : (
          <ServedList roles={roles} printed />
        )}
      </Panel>

      <Panel title="Where this person appears" headingId="rows-heading">
        <ul className="cap-stack" data-gap="2">
          {officers.map((o) => (
            <li key={o.id} className="small">
              {o.role ?? "Advisory board"}, {termLabel(o) ?? "dates not recorded"}: printed as{" "}
              {o.name}
              {o.affiliation ? `, ${o.affiliation}` : ""}
            </li>
          ))}
          {awards.map((a) => (
            <li key={a.id} className="small">
              Award {a.year}: printed as {a.personName}
              {a.institution ? `, ${a.institution}` : ""}
            </li>
          ))}
          {mentored.map((a) => (
            <li key={a.id} className="small">
              Mentor of {a.personName} ({a.year}): printed as {a.mentor}
            </li>
          ))}
        </ul>
        {officers.length + awards.length + mentored.length === 0 ? (
          <p className="cap-muted">Nothing is linked yet.</p>
        ) : null}
      </Panel>

      {person.mergedIntoId ? (
        <Panel title="Split" headingId="split-heading">
          <Stack as={Form} method="post">
            <input type="hidden" name="intent" value="split" />
            <p className="small">
              Makes this a separate person again and takes back the printed rows that carry only
              this person's own spellings.
            </p>
            <button type="submit" disabled={submitting} className="cap-btn">
              Split from the other person
            </button>
          </Stack>
        </Panel>
      ) : (
        <Panel title="Merge into another person" headingId="merge-heading">
          <Stack as={Form} method="get" role="search">
            <TextField
              id="p-find"
              name="find"
              label="Find the person to keep"
              defaultValue={find}
            />
            <button type="submit" className="cap-btn">
              Find
            </button>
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
        </Panel>
      )}
    </div>
  );
}
