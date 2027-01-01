import { useState } from "react";
import { useActionData } from "react-router";
import { SchemaFields } from "capsomer/react/schema-form";
import { TextField } from "capsomer/react/field";
import { RepeaterField } from "capsomer/react/repeater-field";
import { rowsFromForm } from "capsomer/behavior/repeater-field";
import type { FieldSpec } from "capsomer/behavior/schema-form";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { AdminForm } from "~/components/admin-form";
import { FormSection, SectionedPage } from "~/components/form-layout";
import { errorFor, fieldErrorsOf } from "~/lib/field-errors";
import type { FooterLink } from "~/lib/footer-links";
import type { Route } from "./+types/admin.settings";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { PARENT_ORGANIZATION } from "~/lib/brand";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin } from "~/lib/auth.server";
import { ValidationError, getDataAccess, type PlatformSettingsPatch } from "~/lib/data-access";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import "~/styles/member.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Settings"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  await requireAdmin(request);
  const { env } = context.get(cloudflareContext);
  const { settings: store } = getDataAccess(env);
  const [settings, savedAt] = await Promise.all([store.get(), store.savedAt()]);
  return { settings, savedAt };
}

/** A typed number for the data layer to check: empty is null, and words are not a number. */
const numberOf = (form: FormData, name: string) => {
  const raw = String(form.get(name) ?? "").trim();
  return raw ? Number(raw) : null;
};

function parseFooterLinks(form: FormData): FooterLink[] {
  const rows = rowsFromForm(form, "footerLinks", ["label", "url"]);
  if (!rows) throw new ValidationError("Could not read the footer links. Try again.");
  return rows.map(({ label, url }) => ({ label: label ?? "", url: url ?? "" }));
}

// The settings form's fields, by section. Data-access checks each value and authorizes the write.
const IDENTITY: FieldSpec[] = [
  {
    key: "shortName",
    label: "Wordmark (Short Name)",
    kind: "text",
    help: "The short name beside the logo in the header.",
  },
  {
    key: "orgName",
    label: "Display Name",
    kind: "text",
    help: "The organization's name in running text and page titles.",
  },
  {
    key: "orgFullName",
    label: "Full Organization Name",
    kind: "text",
    wide: true,
  },
  {
    key: "tagline",
    label: "Footer Line",
    kind: "text",
    wide: true,
    get help() {
      return `Under the footer's wordmark. Left empty, "${PARENT_ORGANIZATION}".`;
    },
  },
  { key: "parentOrgName", label: "Parent Society Name", kind: "text", wide: true },
  { key: "parentOrgUrl", label: "Parent Society Address", kind: "url", wide: true },
  { key: "stateName", label: "State", kind: "text" },
  { key: "stateCode", label: "State Abbreviation", kind: "text" },
  {
    key: "timeZone",
    label: "Time Zone",
    kind: "text",
    help: "Every meeting time is typed and shown in it, for example America/Chicago.",
  },
  { key: "foundingYear", label: "Founding Year", kind: "number" },
  { key: "contactEmail", label: "Contact Email", kind: "email" },
  {
    key: "facebookUrl",
    label: "Facebook URL",
    kind: "url",
    wide: true,
    help: "Starts with https://",
  },
];
const DEFAULTS: FieldSpec[] = [
  {
    key: "defaultAbstractWordLimit",
    label: "Default Abstract Word Limit",
    kind: "number",
    help: "Used by every meeting that does not set its own limit.",
  },
];

const REGISTRATION: FieldSpec[] = [
  {
    key: "refundsEndAtEarlyDeadline",
    label: "No Refunds After a Meeting's Early Registration Deadline",
    kind: "checkbox",
  },
  {
    key: "deletedRecordYears",
    label: "Years a Deleted Account's Registrations Keep the Name and Email",
    kind: "number",
    help: "Counted from the meeting. After that the registration keeps only what was registered for and what was paid.",
  },
];

const CHARTS: FieldSpec[] = [
  {
    key: "showArchiveCharts",
    label: "Show the Chart of Accepted Abstracts on the Meetings Page",
    kind: "checkbox",
    help: "It counts only abstracts that are already public. Switching it off hides the picture, not the abstracts.",
  },
];

const PEOPLE: FieldSpec[] = [
  {
    key: "activeMonths",
    label: "Months a Member Stays Active",
    kind: "number",
    help: "A person whose last meeting or address date is this recent is shown as active in the admin area.",
  },
];

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireAdmin(request);
  const { env } = context.get(cloudflareContext);
  const form = await readForm(request, FORM_LIMIT);

  try {
    const patch: PlatformSettingsPatch = {
      orgName: String(form.get("orgName") ?? ""),
      shortName: String(form.get("shortName") ?? ""),
      orgFullName: String(form.get("orgFullName") ?? ""),
      tagline: String(form.get("tagline") ?? ""),
      foundingYear: numberOf(form, "foundingYear"),
      contactEmail: String(form.get("contactEmail") ?? ""),
      facebookUrl: String(form.get("facebookUrl") ?? ""),
      footerLinks: parseFooterLinks(form),
      defaultAbstractWordLimit: numberOf(form, "defaultAbstractWordLimit") ?? 0,
      activeMonths: numberOf(form, "activeMonths") ?? 0,
      refundsEndAtEarlyDeadline: form.get("refundsEndAtEarlyDeadline") !== null,
      deletedRecordYears: numberOf(form, "deletedRecordYears") ?? 0,
      showArchiveCharts: form.get("showArchiveCharts") !== null,
      timeZone: String(form.get("timeZone") ?? ""),
      parentOrgName: String(form.get("parentOrgName") ?? ""),
      parentOrgUrl: String(form.get("parentOrgUrl") ?? ""),
      stateName: String(form.get("stateName") ?? ""),
      stateCode: String(form.get("stateCode") ?? ""),
      basedOn: form.has("basedOn") ? Number(form.get("basedOn")) : undefined,
    };
    await getDataAccess(env).settings.update(actor, patch);
  } catch (error) {
    return formError(error);
  }

  return { ok: "Settings saved." };
}

const SECTIONS = [
  { id: "identity", label: "Identity" },
  { id: "footer", label: "Footer Links" },
  { id: "abstracts", label: "Abstracts" },
  { id: "registration", label: "Registration" },
  { id: "people", label: "People" },
  { id: "charts", label: "Charts" },
] as const;

export default function PlatformSettingsScreen({ loaderData }: Route.ComponentProps) {
  const { settings, savedAt } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const errors = fieldErrorsOf(actionData);
  const marks = errors.map(({ id, text }) => ({ key: id, text }));

  const [footerLinks, setFooterLinks] = useState<FooterLink[]>(() => settings.footerLinks);
  // After a save the page shows the links as stored (blank rows the server dropped go), not the rows as typed.
  const [savedLinks, setSavedLinks] = useState(settings.footerLinks);
  if (savedLinks !== settings.footerLinks) {
    setSavedLinks(settings.footerLinks);
    setFooterLinks(settings.footerLinks);
  }

  return (
    <AdminPage title="Settings">
      <FormStatus status={status} />

      <SectionedPage sections={SECTIONS}>
        <AdminForm
          intent="save"
          fields={{ basedOn: String(savedAt) }}
          submit="Save Settings"
          busy="Saving..."
          cancelTo="/admin"
          errors={errors}
          post={actionData}
          sticky
        >
          <FormSection title="Identity" id="identity">
            <SchemaFields specs={IDENTITY} values={settings} errors={marks} />
          </FormSection>

          <FormSection
            title="Footer Links"
            id="footer"
            help="Shown in the footer of every public page, in this order. A path starts with a slash."
          >
            <RepeaterField
              legend={<span className="cap-sr-only">Footer Links</span>}
              error={errorFor(errors, "footer")}
              rows={footerLinks}
              onChange={setFooterLinks}
              newRow={() => ({ label: "", url: "" })}
              rowLabel={(i) => `Link ${i + 1}`}
              addLabel="Add Footer Link"
              name="footerLinks"
              json
            >
              {(link, { set, name, index }) => (
                <>
                  <TextField
                    label="Label"
                    labelHidden={index > 0}
                    name={name("label")}
                    value={link.label}
                    onChange={(e) => set({ label: e.target.value })}
                  />
                  <TextField
                    label="URL or Path"
                    labelHidden={index > 0}
                    name={name("url")}
                    value={link.url}
                    onChange={(e) => set({ url: e.target.value })}
                  />
                </>
              )}
            </RepeaterField>
          </FormSection>

          <FormSection title="Abstracts" id="abstracts">
            <SchemaFields specs={DEFAULTS} values={settings} errors={marks} />
          </FormSection>

          <FormSection title="Registration" id="registration">
            <SchemaFields specs={REGISTRATION} values={settings} errors={marks} />
          </FormSection>

          <FormSection title="People" id="people">
            <SchemaFields specs={PEOPLE} values={settings} errors={marks} />
          </FormSection>

          <FormSection title="Charts" id="charts">
            <SchemaFields specs={CHARTS} values={settings} errors={marks} />
          </FormSection>
        </AdminForm>
      </SectionedPage>
    </AdminPage>
  );
}
