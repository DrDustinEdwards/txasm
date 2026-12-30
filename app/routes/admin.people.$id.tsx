import { AdminForm } from "~/components/admin-form";
import {
  AddPanel,
  DangerSection,
  FormSection,
  useAddPanel,
  PanelButton,
} from "~/components/form-layout";
import { FactList } from "~/components/fact-list";
import { fieldErrorsOf, errorFor } from "~/lib/field-errors";
import { requireFields } from "~/lib/admin-form.server";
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
import { SchoolsPanel } from "~/components/person-schools-panel";
import { yearFrom } from "~/lib/person-schools";
import { Form, redirect, useActionData } from "react-router";
import { ConfirmForm, RowAction } from "~/components/confirm-form";
import type { Route } from "./+types/admin.people.$id";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { refuse, requireArea } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { termLabel } from "~/lib/data-access/officers";
import { formatDate } from "capsomer/behavior/time";
import { liftSuppression } from "~/lib/suppression-sync.server";
import { DATE_MEDIUM, spaceSlashes } from "~/lib/format";
import { EMAIL_SOURCE_LABELS, UNDELIVERABLE_LABELS } from "~/lib/vocab";
import { MeetingsList, MembershipLine, ServedList } from "~/components/person-service";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Person"));
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { actor } = await requireArea(request, "people");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const detail = await da.people
    .get(actor, params.id)
    .catch((error) => refuse(error, request, "person"));
  const q = new URL(request.url).searchParams.get("find") ?? "";
  const candidates = q
    ? (await da.people.list(actor, q, 20)).filter((p) => p.id !== params.id)
    : [];
  const merged = new URL(request.url).searchParams.get("merged");
  const { activeMonths } = await da.settings.get();
  const listLines = await da.memberList.linesOf(actor, detail.person.id);
  return {
    ...detail,
    listLines,
    active: isActive(detail.lastActive, activeMonths),
    activeMonths,
    find: q,
    candidates,
    justMerged: detail.mergedFrom.find((m) => m.id === merged) ?? null,
  };
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "people");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const text = (key: string) => String(form.get(key) ?? "");
  try {
    switch (text("intent")) {
      case "update":
        requireFields(form, { displayName: "the person's name" }, "");
        await da.people.update(actor, params.id, {
          displayName: text("displayName"),
          institution: text("institution"),
          orcid: text("orcid"),
        });
        return { ok: "Saved." };
      case "addName":
        requireFields(form, { name: "the spelling" });
        await da.people.addName(actor, params.id, text("name"));
        return { ok: "Spelling added." };
      case "addSchool":
        requireFields(form, { institution: "the school" });
        await da.people.addSchool(actor, params.id, {
          institution: text("institution"),
          fromYear: yearFrom(text("fromYear")),
          toYear: yearFrom(text("toYear")),
          current: form.get("current") !== null,
        });
        return { ok: "School added." };
      case "removeSchool":
        await da.people.removeSchool(actor, params.id, text("schoolId"));
        return { ok: "School removed." };
      case "merge":
        // This person is folded into the one chosen: it stays as a merged record and can be split again.
        await da.people.merge(actor, text("winnerId"), params.id);
        return redirect(`/admin/people/${text("winnerId")}?merged=${params.id}`);
      case "split":
        await da.people.split(actor, params.id);
        return { ok: "Merge undone." };
      case "unlinkListLine":
        // A wrong "same person" answer on Names to Review: the line goes back there.
        await da.memberList.unlinkMemberListLine(actor, text("lineId"));
        return { ok: "Taken off. The line waits on Names to Review again." };
      case "clearUndeliverable":
        await da.undeliverable.clear(actor, text("addressId"), (email) =>
          liftSuppression(context.get(cloudflareContext).env, email),
        );
        return { ok: "Mark cleared." };
    }
  } catch (error) {
    return formError(error);
  }
  return { error: "Unknown action." };
}

export default function AdminPerson({ loaderData }: Route.ComponentProps) {
  const { person, names, emails, officers, awards, mentored, find, candidates } = loaderData;
  const { schools } = loaderData;
  const { roles, membership, mergedInto, mergedFrom, justMerged, lastActive, meetings } =
    loaderData;
  const { active, activeMonths, listLines } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const errors = fieldErrorsOf(actionData);
  const edit = useAddPanel(actionData, "update");
  const spelling = useAddPanel(actionData, "addName");

  return (
    <AdminPage
      title={person.displayName}
      crumbs={[{ label: "People", href: "/admin/people" }]}
      badges={
        <>
          <Pill tone={active ? "ok" : "muted"}>{active ? "Active" : "Not Active"}</Pill>
          {mergedInto ? <Pill tone="muted">Merged</Pill> : null}
        </>
      }
      actions={
        mergedInto ? undefined : (
          <>
            <PanelButton panel={edit} primary>
              Edit Details
            </PanelButton>
          </>
        )
      }
    >
      <FormStatus status={status} />

      {justMerged ? (
        <Banner
          tone="ok"
          actions={
            <RowAction
              intent="split"
              fields={{}}
              variant="default"
              action={`/admin/people/${justMerged.id}`}
            >
              Undo the Merge
            </RowAction>
          }
        >
          Merged {justMerged.displayName} into {person.displayName}.
        </Banner>
      ) : null}

      {mergedInto ? (
        <Banner
          tone="warn"
          actions={
            <RowAction intent="split" fields={{}} variant="default">
              Undo the Merge
            </RowAction>
          }
        >
          Merged into <Link to={`/admin/people/${mergedInto.id}`}>{mergedInto.displayName}</Link>.
        </Banner>
      ) : null}

      <AddPanel open={edit.open} title="Edit Details" id="edit-details">
        <AdminForm
          intent="update"
          submit="Save Details"
          busy="Saving..."
          onCancel={edit.hide}
          errors={errors}
          post={actionData}
        >
          <FormSection>
            <TextField
              id="displayName"
              name="displayName"
              label="Name"
              required
              defaultValue={person.displayName}
              error={errorFor(errors, "displayName")}
            />
            <TextField
              id="institution"
              name="institution"
              label="Institution"
              defaultValue={person.institution ?? ""}
            />
            <TextField
              id="orcid"
              name="orcid"
              label="ORCID"
              defaultValue={person.orcid ?? ""}
              help="Sixteen digits in four groups, such as 0000-0002-1825-0097."
            />
          </FormSection>
        </AdminForm>
      </AddPanel>

      <Panel title="Details" headingId="details-heading">
        <FactList
          facts={[
            { label: "Institution", value: person.institution ?? "Not recorded" },
            { label: "ORCID", value: person.orcid ?? "Not recorded" },
            {
              label: "Last Active",
              value: lastActive
                ? `The meeting of ${formatDate(lastActive, DATE_MEDIUM)}`
                : "No meeting or address date on record",
            },
          ]}
        />
      </Panel>

      <SchoolsPanel
        schools={schools}
        personName={person.displayName}
        merged={Boolean(mergedInto)}
        errors={errors}
        post={actionData}
      />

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
            <ul className="divided" aria-label={`Spellings From ${m.displayName}`}>
              {(m.names.length > 0 ? m.names.map((n) => n.name) : [m.displayName]).map((name) => (
                <li key={name} className="row-pad">
                  {name}
                </li>
              ))}
            </ul>
          </Stack>
        ))}
        {mergedInto ? null : spelling.open ? (
          <AdminForm
            intent="addName"
            submit="Add Spelling"
            busy="Adding..."
            onCancel={spelling.hide}
            errors={errors}
            post={actionData}
          >
            <TextField
              id="name"
              name="name"
              label="Another Spelling"
              required
              error={errorFor(errors, "name")}
            />
          </AdminForm>
        ) : (
          <div>
            <PanelButton panel={spelling}>Add Spelling</PanelButton>
          </div>
        )}
      </Panel>

      {emails.length > 0 ? (
        <Panel title="Email Addresses" headingId="emails-heading">
          <ul className="divided" aria-label="Email Addresses">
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
                {e.undeliverable ? (
                  <>
                    {" "}
                    <Pill tone="muted">
                      {UNDELIVERABLE_LABELS[e.undeliverable.reason]},{" "}
                      {formatDate(e.undeliverable.createdAt, DATE_MEDIUM)}
                    </Pill>{" "}
                    {e.undeliverable.reason === "complaint" ? (
                      <ConfirmForm
                        intent="clearUndeliverable"
                        fields={{ addressId: e.undeliverable.id }}
                        variant="default"
                        label={`Clear the spam complaint on ${e.email}`}
                        confirm={{
                          title: `Clear the spam complaint on ${e.email}?`,
                          body: [
                            "This person marked our mail as spam. Clearing it lets the site email them again.",
                          ],
                          action: "Clear Complaint",
                        }}
                      >
                        Clear Spam Complaint
                      </ConfirmForm>
                    ) : (
                      <RowAction
                        intent="clearUndeliverable"
                        fields={{ addressId: e.undeliverable.id }}
                        variant="default"
                        label={`Clear the bounce on ${e.email}`}
                      >
                        Clear Bounce
                      </RowAction>
                    )}
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      <Panel title="Membership and Meetings" headingId="service-heading">
        <p>
          <MembershipLine membership={membership} />
        </p>
        <p>
          <Text as="span" size="small" tone="muted">
            Active means within {activeMonths} months (Settings).
          </Text>
        </p>
        {listLines.length > 0 ? (
          <ul className="divided" aria-label="Membership List Lines">
            {listLines.map((line) => (
              <li key={line.id} className="row-pad">
                Membership list of {line.batch}: {line.givenName} {line.familyName}
                {line.category ? `, ${line.category}` : ""}
                {line.affiliation ? `, ${line.affiliation}` : ""}{" "}
                {line.personCreated ? null : (
                  <ConfirmForm
                    intent="unlinkListLine"
                    fields={{ lineId: line.id }}
                    variant="default"
                    label={`Take the ${line.batch} line off ${person.displayName}`}
                    confirm={{
                      title: `Take this line off ${person.displayName}?`,
                      body: [
                        `The line leaves ${person.displayName}, with the address it filed on them, and waits on Names to Review again.`,
                      ],
                      action: "Take Off",
                    }}
                  >
                    Not This Person
                  </ConfirmForm>
                )}
              </li>
            ))}
          </ul>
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
        <ul className="divided" aria-label="Where This Person Appears">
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
              Mentor of {a.personName} ({a.year}): printed as {spaceSlashes(a.mentor)}
            </li>
          ))}
        </ul>
        {officers.length + awards.length + mentored.length === 0 ? (
          <Text tone="muted">Nothing is linked yet.</Text>
        ) : null}
      </Panel>

      {mergedInto ? null : (
        <DangerSection title="Merge Into Another Person">
          <Text size="small" tone="muted">
            Use this when two records are the same person. {person.displayName} is folded into the
            person you keep, and the merge can be undone.
          </Text>
          <Form method="get" role="search" className="form-column">
            <TextField
              id="p-find"
              name="find"
              label="Find the Person to Keep"
              defaultValue={find}
            />
            <div>
              <button type="submit" className="cap-btn">
                Find
              </button>
            </div>
          </Form>
          {candidates.map((c) => (
            <div key={c.id}>
              <ConfirmForm
                intent="merge"
                fields={{ winnerId: c.id }}
                variant="default"
                confirm={{
                  title: `Merge ${person.displayName} into ${c.displayName}?`,
                  body: [
                    `${person.displayName}'s spellings, email addresses, service, and awards now show under ${c.displayName}.`,
                    `${person.displayName} stays as a merged record, and the merge can be undone from either page.`,
                  ],
                  action: "Merge",
                }}
              >
                Merge into {c.displayName}
                {c.institution ? ` (${c.institution})` : ""}
              </ConfirmForm>
            </div>
          ))}
        </DangerSection>
      )}
    </AdminPage>
  );
}
