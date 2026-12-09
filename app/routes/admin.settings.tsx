import { Stack } from "capsomer/react/stack";
import { useState } from "react";
import { Form, useActionData, useNavigation } from "react-router";
import { SchemaFields } from "capsomer/react/schema-form";
import { Check, TextField } from "capsomer/react/field";
import { RepeaterField } from "capsomer/react/repeater-field";
import { rowsFromForm } from "capsomer/behavior/repeater-field";
import type { FieldSpec } from "capsomer/behavior/schema-form";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Panel } from "capsomer/react/panel";
import type { Route } from "./+types/admin.settings";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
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
import { PROFILE_ROLES, PROFILE_ROLE_LABELS } from "~/lib/vocab";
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
    label: "Wordmark (short name)",
    kind: "text",
    placeholder: "TXASM",
  },
  {
    key: "orgName",
    label: "Display name",
    kind: "text",
    placeholder: "Texas Branch ASM",
  },
  {
    key: "orgFullName",
    label: "Full organization name",
    kind: "text",
    wide: true,
  },
  { key: "foundingYear", label: "Founding year", kind: "number" },
  { key: "contactEmail", label: "Contact email", kind: "email" },
  {
    key: "facebookUrl",
    label: "Facebook URL",
    kind: "url",
    wide: true,
    placeholder: "https://www.facebook.com/groups/...",
  },
];
const DEFAULTS: FieldSpec[] = [
  {
    key: "defaultAbstractWordLimit",
    label: "Default abstract word limit",
    kind: "number",
  },
];

const REGISTRATION: FieldSpec[] = [
  {
    key: "conductText",
    label: "Code of conduct agreement",
    kind: "textarea",
    wide: true,
    help: "The sentence a registrant ticks to agree. Leave it empty and none is asked.",
  },
  {
    key: "conductUrl",
    label: "Code of conduct link",
    kind: "text",
    wide: true,
    placeholder: "https://",
  },
  {
    key: "refundsEndAtEarlyDeadline",
    label: "No refunds after a meeting's early registration deadline",
    kind: "checkbox",
  },
  {
    key: "deletedRecordYears",
    label: "Years a deleted account's registrations keep the name and email",
    kind: "number",
    help: "Counted from the meeting. After that the registration keeps only what was registered for and what was paid.",
  },
];

const PEOPLE: FieldSpec[] = [
  {
    key: "activeMonths",
    label: "Months a member stays active",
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
      foundingYear: parseYear(form.get("foundingYear"), "Founding year"),
      contactEmail: String(form.get("contactEmail") ?? ""),
      facebookUrl: String(form.get("facebookUrl") ?? ""),
      footerLinks: parseFooterLinks(form),
      defaultAbstractWordLimit: parseWordLimit(form.get("defaultAbstractWordLimit")),
      profileRoles: form.getAll("profileRoles").map(String),
      activeMonths: parseWhole(form.get("activeMonths"), "Active months"),
      conductText: String(form.get("conductText") ?? ""),
      conductUrl: String(form.get("conductUrl") ?? ""),
      refundsEndAtEarlyDeadline: form.get("refundsEndAtEarlyDeadline") !== null,
      deletedRecordYears: parseWhole(form.get("deletedRecordYears"), "Years to keep a record"),
    };
    await getDataAccess(env).settings.update(actor, patch);
  } catch (error) {
    return formError(error);
  }

  return { ok: "Settings saved." };
}

export default function PlatformSettingsScreen({ loaderData }: Route.ComponentProps) {
  const { settings } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";

  const [footerLinks, setFooterLinks] = useState<FooterLink[]>(() => settings.footerLinks);
  // After a save the page shows the links as stored (blank rows the server dropped go), not the rows as typed.
  const [savedLinks, setSavedLinks] = useState(settings.footerLinks);
  if (savedLinks !== settings.footerLinks) {
    setSavedLinks(settings.footerLinks);
    setFooterLinks(settings.footerLinks);
  }

  return (
    <AdminPage title="Settings" narrow>
      <FormStatus status={status} />

      <Stack as={Form} method="post" noValidate gap={6}>
        <Panel title="Identity">
          <SchemaFields specs={IDENTITY} values={settings} />
        </Panel>

        <Panel title="Footer Links">
          <RepeaterField
            legend={<span className="cap-sr-only">Footer links</span>}
            rows={footerLinks}
            onChange={setFooterLinks}
            newRow={() => ({ label: "", url: "" })}
            rowLabel={(i) => `Link ${i + 1}`}
            addLabel="Add footer link"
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
                  label="URL or path"
                  labelHidden={index > 0}
                  name={name("url")}
                  value={link.url}
                  onChange={(e) => set({ url: e.target.value })}
                  placeholder="/branch-officers"
                />
              </>
            )}
          </RepeaterField>
        </Panel>

        <Panel title="Defaults">
          <SchemaFields specs={DEFAULTS} values={settings} />
        </Panel>

        <Panel title="Registration">
          <SchemaFields specs={REGISTRATION} values={settings} />
        </Panel>

        <Panel title="People">
          <Stack gap={4}>
            <fieldset className="member-checks">
              <legend>Groups with a Public Page</legend>
              {PROFILE_ROLES.map((role) => (
                <Check
                  key={role}
                  name="profileRoles"
                  value={role}
                  defaultChecked={settings.profileRoles.includes(role)}
                  label={PROFILE_ROLE_LABELS[role]}
                />
              ))}
            </fieldset>
            <SchemaFields specs={PEOPLE} values={settings} />
          </Stack>
        </Panel>

        <div className="cap-cluster">
          <button type="submit" disabled={submitting} className="cap-btn" data-variant="primary">
            {submitting ? "Saving..." : "Save settings"}
          </button>
        </div>
      </Stack>
    </AdminPage>
  );
}
