import { useActionData } from "react-router";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Check, Field, TextField } from "capsomer/react/field";
import { NativeSelect } from "capsomer/react/select-native";
import { Pill } from "capsomer/react/status";
import { Text } from "capsomer/react/text";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import type { Route } from "./+types/admin.officers.$officerId";
import { AdminForm } from "~/components/admin-form";
import { AdminPage } from "~/components/admin-page";
import { ConfirmForm } from "~/components/confirm-form";
import { DangerSection, FieldPair, FormSection } from "~/components/form-layout";
import { SortOrderField } from "~/components/sort-order-field";
import { refuse, requireArea } from "~/lib/auth.server";
import { getDataAccess, isAdmin, NotFoundError, ValidationError } from "~/lib/data-access";
import { errorFor, fieldErrorsOf } from "~/lib/field-errors";
import { runAdminIntent, parseSortOrder, FORM_LIMIT } from "~/lib/form.server";
import { OFFICER_AREAS, OFFICER_AREA_NAMES } from "~/lib/officer-areas";
import { pageTitle } from "~/lib/site-meta";
import { OFFICER_SECTION_LABELS, OFFICER_SECTIONS, type OfficerSection } from "~/lib/vocab";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Branch Officer"));
}

const LIST = "/admin/officers";

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { actor } = await requireArea(request, "content");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const url = new URL(request.url);
  const asked = url.searchParams.get("section");
  const section: OfficerSection = OFFICER_SECTIONS.includes(asked as OfficerSection)
    ? (asked as OfficerSection)
    : "officer";
  // Who may open the admin area is the admins' to see and change; an officer editing this page gets the details alone.
  const access = isAdmin(actor) ? Object.fromEntries(await da.officerAccess.list(actor)) : null;
  if (params.officerId === "new") return { row: null, section, access };
  const row = (await da.branchOfficers.listAll(actor)).find((o) => o.id === params.officerId);
  if (!row) refuse(new NotFoundError("Not found"), request, "officer");
  return { row, section: row.section as OfficerSection, access };
}

function optionalYear(value: FormDataEntryValue | null): number | null {
  const raw = String(value ?? "").trim();
  if (raw === "") return null;
  const n = Number(raw);
  if (!Number.isInteger(n)) throw new ValidationError("A term year is a whole number.");
  return n;
}

function readInput(form: FormData) {
  const text = (key: string) => String(form.get(key) ?? "");
  return {
    section: text("section") as OfficerSection,
    role: text("role"),
    name: text("name"),
    affiliation: text("affiliation"),
    location: text("location"),
    phone: text("phone"),
    email: text("email"),
    term: text("term"),
    termStart: optionalYear(form.get("termStart")),
    termEnd: optionalYear(form.get("termEnd")),
    sortOrder: parseSortOrder(form.get("sortOrder")),
  };
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "content");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, FORM_LIMIT);
  const intent = String(form.get("intent") ?? "");
  const id = params.officerId;
  const list = (section: string) => `${LIST}?show=${encodeURIComponent(section)}`;
  const section = String(form.get("section") ?? "officer");
  const back = intent === "access" || intent === "access-remove" ? `${LIST}/${id}` : list(section);
  return runAdminIntent(intent, back, {
    remove: () => da.branchOfficers.remove(actor, id),
    create: () => da.branchOfficers.create(actor, readInput(form)),
    update: () => da.branchOfficers.update(actor, id, readInput(form)),
    access: () =>
      da.officerAccess.set(actor, id, {
        email: String(form.get("accountEmail") ?? ""),
        areas: form.getAll("areas").map(String),
      }),
    "access-remove": () => da.officerAccess.remove(actor, id),
  });
}

export default function AdminOfficer({ loaderData }: Route.ComponentProps) {
  const { row, section, access } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const errors = fieldErrorsOf(actionData);
  const name = row?.name ?? "this entry";
  const mine = row ? access?.[row.id] : undefined;
  const back = `${LIST}?show=${section}`;
  return (
    <AdminPage
      title={row ? (row.name ?? "Not Recorded") : "Add Person"}
      crumbs={[{ label: "Branch Officers", href: back }]}
      badges={
        row ? (
          <span className="cap-cluster">
            <Pill tone="info">{OFFICER_SECTION_LABELS[row.section as OfficerSection]}</Pill>
            {access && row.section === "officer" ? (
              <Pill tone={mine ? "ok" : "muted"}>
                {mine ? "Admin Access On" : "No Admin Access"}
              </Pill>
            ) : null}
          </span>
        ) : undefined
      }
    >
      <FormStatus status={status} />

      <AdminForm
        intent={row ? "update" : "create"}
        submit={row ? "Save Changes" : "Add Person"}
        busy={row ? "Saving..." : "Adding..."}
        cancelTo={back}
        errors={errors}
        post={actionData}
        sticky
      >
        <FormSection title="Position">
          <Field label="Section" id="section">
            <NativeSelect
              name="section"
              defaultValue={row?.section ?? section}
              options={OFFICER_SECTIONS.map((s) => ({
                value: s,
                label: OFFICER_SECTION_LABELS[s],
              }))}
            />
          </Field>
          <TextField id="role" name="role" label="Office" defaultValue={row?.role ?? ""} />
          <FieldPair>
            <TextField
              id="termStart"
              name="termStart"
              label="Term Start Year"
              help="A term begins on July 1 of this year."
              inputMode="numeric"
              defaultValue={row?.termStart ?? ""}
              error={errorFor(errors, "termStart")}
            />
            <TextField
              id="termEnd"
              name="termEnd"
              label="Term End Year"
              help="A term ends on June 30 of this year. Leave it empty when the end is not known."
              inputMode="numeric"
              defaultValue={row?.termEnd ?? ""}
              error={errorFor(errors, "termEnd")}
            />
          </FieldPair>
          <TextField
            id="term"
            name="term"
            label="Term, as Printed"
            help="Shown only when no start year is set."
            defaultValue={row?.term ?? ""}
          />
        </FormSection>

        <FormSection title="Person">
          <TextField id="name" name="name" label="Name" defaultValue={row?.name ?? ""} />
          <TextField
            id="affiliation"
            name="affiliation"
            label="Affiliation or Institution"
            defaultValue={row?.affiliation ?? ""}
          />
          <TextField
            id="location"
            name="location"
            label="Location"
            defaultValue={row?.location ?? ""}
          />
        </FormSection>

        <FormSection title="Contact">
          <TextField id="phone" name="phone" label="Phone" defaultValue={row?.phone ?? ""} />
          <TextField
            id="email"
            name="email"
            label="Email"
            type="email"
            defaultValue={row?.email ?? ""}
            error={errorFor(errors, "email")}
          />
        </FormSection>

        <FormSection title="Order">
          <SortOrderField
            id="sortOrder"
            defaultValue={row?.sortOrder}
            help="People are listed lowest number first."
          />
        </FormSection>
      </AdminForm>

      {row && access && row.section === "officer" ? (
        <AdminForm
          intent="access"
          submit={mine ? "Save Access" : "Give Access"}
          busy="Saving..."
          cancelTo={back}
        >
          <FormSection
            title="Admin Area Access"
            id="access"
            help="The account this officer signs in with, and the parts of the admin area it opens."
          >
            <TextField
              id="accountEmail"
              name="accountEmail"
              label="Sign-In Email"
              type="email"
              defaultValue={mine?.email ?? row.email ?? ""}
            />
            <fieldset className="form-fields">
              <Text as="legend" weight="strong">
                Areas
              </Text>
              {OFFICER_AREAS.map((area) => (
                <Check
                  key={area}
                  name="areas"
                  value={area}
                  label={OFFICER_AREA_NAMES[area]}
                  // Every area is ticked for a new officer; one who has access shows what they have.
                  defaultChecked={mine ? mine.areas.includes(area) : true}
                />
              ))}
            </fieldset>
          </FormSection>
        </AdminForm>
      ) : null}

      {row ? (
        <DangerSection title="Remove This Entry">
          <Text size="small" tone="muted">
            Removing {name} takes the entry off the Branch Officers page
            {mine ? " and ends their admin area access" : ""}. It cannot be undone.
          </Text>
          <div className="cap-cluster">
            {mine ? (
              <ConfirmForm
                intent="access-remove"
                fields={{}}
                variant="default"
                confirm={{
                  title: `Remove ${name}'s access?`,
                  body: [
                    `${name} loses the areas opened here. A meeting role they hold stays, and so does their entry on the Branch Officers page.`,
                  ],
                  action: "Remove Access",
                }}
              >
                Remove Access
              </ConfirmForm>
            ) : null}
            <ConfirmForm
              intent="remove"
              fields={{ section: row.section }}
              variant="default"
              confirm={{
                title: `Remove ${name}?`,
                body: [
                  `The entry comes off the Branch Officers page${mine ? " and their admin area access ends" : ""}. This cannot be undone.`,
                ],
                action: "Remove Entry",
              }}
            >
              Remove Entry
            </ConfirmForm>
          </div>
        </DangerSection>
      ) : null}
    </AdminPage>
  );
}
