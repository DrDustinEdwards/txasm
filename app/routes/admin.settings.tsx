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
import { fieldErrorsOf } from "~/lib/field-errors";
import type { Route } from "./+types/admin.settings";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { PARENT_ORGANIZATION } from "~/lib/brand";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin } from "~/lib/auth.server";
import {
  ValidationError,
  getDataAccess,
  type FooterLink,
  type PlatformSettingsPatch,
} from "~/lib/data-access";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, parseYear, FORM_LIMIT } from "~/lib/form.server";
import "~/styles/member.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Settings"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  await requireAdmin(request);
  const { env } = context.get(cloudflareContext);
  const settings = await getDataAccess(env).settings.get();
  return { settings };
}

function parseWordLimit(value: FormDataEntryValue | null): number {
  const raw = String(value ?? "").trim();
  const n = Number(raw);
  if (!Number.isInteger(n)) {
    throw new ValidationError("The default word limit must be a whole number.");
  }
  return n;
}

function parseWhole(value: FormDataEntryValue | null, name: string): number {
  const n = Number(String(value ?? "").trim());
  if (!Number.isInteger(n)) throw new ValidationError(`${name} must be a whole number.`);
  return n;
}

function parseFooterLinks(form: FormData): FooterLink[] {
  const rows = rowsFromForm(form, "footerLinks", ["label", "url"]);
  if (!rows) throw new ValidationError("Could not read the footer links. Try again.");
  return rows.map(({ label, url }) => ({ label: label ?? "", url: url ?? "" }));
}

// The settings form's fields, by section. The action reads them itself (parseYear, parseWordLimit) so
// its messages stay in the admin's words; data-access validates and authorizes the write.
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
    help: `Under the footer's wordmark. Left empty, "${PARENT_ORGANIZATION}".`,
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
      foundingYear: parseYear(form.get("foundingYear"), "Founding year"),
      contactEmail: String(form.get("contactEmail") ?? ""),
      facebookUrl: String(form.get("facebookUrl") ?? ""),
      footerLinks: parseFooterLinks(form),
      defaultAbstractWordLimit: parseWordLimit(form.get("defaultAbstractWordLimit")),
      activeMonths: parseWhole(form.get("activeMonths"), "Active months"),
      refundsEndAtEarlyDeadline: form.get("refundsEndAtEarlyDeadline") !== null,
      deletedRecordYears: parseWhole(form.get("deletedRecordYears"), "Years to keep a record"),
      showArchiveCharts: form.get("showArchiveCharts") !== null,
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
  const { settings } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);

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
          submit="Save Settings"
          busy="Saving..."
          cancelTo="/admin"
          errors={fieldErrorsOf(actionData)}
          post={actionData}
          sticky
        >
          <FormSection title="Identity" id="identity">
            <SchemaFields specs={IDENTITY} values={settings} />
          </FormSection>

          <FormSection
            title="Footer Links"
            id="footer"
            help="Shown in the footer of every public page, in this order. A path starts with a slash."
          >
            <RepeaterField
              legend={<span className="cap-sr-only">Footer Links</span>}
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
            <SchemaFields specs={DEFAULTS} values={settings} />
          </FormSection>

          <FormSection title="Registration" id="registration">
            <SchemaFields specs={REGISTRATION} values={settings} />
          </FormSection>

          <FormSection title="People" id="people">
            <SchemaFields specs={PEOPLE} values={settings} />
          </FormSection>

          <FormSection title="Charts" id="charts">
            <SchemaFields specs={CHARTS} values={settings} />
          </FormSection>
        </AdminForm>
      </SectionedPage>
    </AdminPage>
  );
}
