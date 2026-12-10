import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { Panel } from "capsomer/react/panel";
import { RichText } from "capsomer/react/trusted-html";
import { Banner } from "capsomer/react/banner";
import { Empty } from "capsomer/react/empty";
import { Check, Field, TextField } from "capsomer/react/field";
import { NativeSelect } from "capsomer/react/select-native";
import { IntentForm } from "~/components/intent-form";
import { AdminForm } from "~/components/admin-form";
import { FieldPair, FormSection } from "~/components/form-layout";
import { data, useActionData } from "react-router";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { AdminPage } from "~/components/admin-page";
import type { Route } from "./+types/admin.editions.$editionId.certificates";
import { pageTitle } from "~/lib/site-meta";
import { requireChairEdition, requireChairForm } from "~/lib/auth.server";
import { formError } from "~/lib/form.server";
import {
  CERTIFICATE_FIELDS,
  CERTIFICATE_KINDS,
  certificateReady,
  signersSet,
  type CertificateKind,
} from "~/lib/data-access/certificates";
import "~/styles/admin-pages.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Certificates"));
}

const KIND_TITLES: Record<CertificateKind, string> = {
  presentation: "Certificates of Presentation",
  award: "Award Certificates",
  attendance: "Certificates of Attendance",
};
const KIND_EMPTY: Record<CertificateKind, string> = {
  presentation: "No abstract has been accepted yet, so there is no presenter to print one for.",
  award: "No award recipient is recorded for this meeting.",
  attendance: "No one has been checked in at this meeting.",
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const [{ settings, presentations, awards, attendance }, copySources] = await Promise.all([
    da.certificates.list(actor, edition.id),
    da.certificates.copySources(actor, edition.id),
  ]);
  return {
    edition,
    settings,
    ready: {
      presentation: certificateReady(settings, "presentation"),
      award: certificateReady(settings, "award"),
      attendance: certificateReady(settings, "attendance"),
    },
    signers: signersSet(settings),
    recipients: { presentation: presentations, award: awards, attendance },
    copySources,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const { actor, da, form, intent } = await requireChairForm(request, params.editionId);
  const text = (name: string) => String(form.get(name) ?? "");
  try {
    if (intent === "copy") {
      await da.certificates.copyFrom(actor, params.editionId, text("fromEditionId"));
      return { ok: "Wording and signers copied." };
    }
    if (intent !== "save") return data({ error: "Unknown action." }, { status: 400 });
    await da.certificates.save(actor, params.editionId, {
      presentationHeading: text("presentationHeading"),
      presentationText: text("presentationText"),
      awardHeading: text("awardHeading"),
      awardText: text("awardText"),
      attendanceHeading: text("attendanceHeading"),
      attendanceText: text("attendanceText"),
      signer1Name: text("signer1Name"),
      signer1Title: text("signer1Title"),
      signer2Name: text("signer2Name"),
      signer2Title: text("signer2Title"),
      released: form.get("released") === "on",
    });
    return { ok: "The certificate settings are saved." };
  } catch (error) {
    return formError(error);
  }
}

function WordingFields({
  kind,
  settings,
}: {
  kind: CertificateKind;
  settings: Route.ComponentProps["loaderData"]["settings"];
}) {
  const heading = `${kind}Heading` as const;
  const body = `${kind}Text` as const;
  return (
    <FormSection title={KIND_TITLES[kind]}>
      <TextField
        id={heading}
        name={heading}
        label="Heading"
        defaultValue={settings[heading]}
        maxLength={120}
      />
      <Field
        id={body}
        label="Wording"
        help={`Put ${CERTIFICATE_FIELDS[kind].map((field) => `{${field}}`).join(", ")} where the recipient's own words go.`}
      >
        <textarea
          id={body}
          name={body}
          rows={4}
          maxLength={800}
          defaultValue={settings[body]}
          className="cap-input"
        />
      </Field>
    </FormSection>
  );
}

export default function Certificates({ loaderData }: Route.ComponentProps) {
  const { edition, settings, ready, signers, recipients, copySources } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const base = `/certificates/${edition.id}`;
  const unset = CERTIFICATE_KINDS.filter((kind) => !ready[kind]);

  return (
    <AdminPage title="Certificates" edition={edition}>
      <FormStatus status={status} />
      {unset.length > 0 ? (
        <Banner tone="warn" title="The Wording Is Not Set">
          {unset.map((kind) => KIND_TITLES[kind]).join(" and ")} cannot be downloaded until their
          heading and wording are filled in below.
        </Banner>
      ) : null}
      {!signers ? (
        <Banner tone="warn" title="No One Is Set to Sign">
          Certificates print without a signature line until a signer is entered below.
        </Banner>
      ) : null}

      {copySources.length > 0 ? (
        <Panel title="Copy Another Meeting's Wording">
          <IntentForm intent="copy" submit="Copy Wording" size="sm">
            <Field label="Meeting" id="fromEditionId">
              <NativeSelect
                id="fromEditionId"
                name="fromEditionId"
                options={copySources.map((e) => ({ value: e.id, label: e.name }))}
              />
            </Field>
          </IntentForm>
        </Panel>
      ) : null}

      <AdminForm
        intent="save"
        submit="Save Wording and Signers"
        busy="Saving..."
        cancelTo={`/admin/editions/${edition.id}`}
        post={actionData}
        sticky
      >
        {CERTIFICATE_KINDS.map((kind) => (
          <WordingFields key={kind} kind={kind} settings={settings} />
        ))}
        <FormSection title="Signers" help="Printed under the wording on every certificate.">
          <FieldPair>
            <TextField
              id="signer1Name"
              name="signer1Name"
              label="First Signer"
              defaultValue={settings.signer1Name}
              maxLength={100}
            />
            <TextField
              id="signer1Title"
              name="signer1Title"
              label="First Signer's Title"
              defaultValue={settings.signer1Title}
              maxLength={120}
            />
          </FieldPair>
          <FieldPair>
            <TextField
              id="signer2Name"
              name="signer2Name"
              label="Second Signer"
              defaultValue={settings.signer2Name}
              maxLength={100}
            />
            <TextField
              id="signer2Title"
              name="signer2Title"
              label="Second Signer's Title"
              defaultValue={settings.signer2Title}
              maxLength={120}
            />
          </FieldPair>
        </FormSection>
        <FormSection title="Release">
          <Check
            id="released"
            name="released"
            defaultChecked={Boolean(settings.releasedAt)}
            label="Release Certificates"
          />
          <Text size="small" tone="muted">
            When this is on, presenters, award recipients and attendees can download their own
            certificate from their account.
          </Text>
        </FormSection>
      </AdminForm>

      {CERTIFICATE_KINDS.map((kind) => (
        <Panel key={kind} title={KIND_TITLES[kind]}>
          {recipients[kind].length === 0 ? (
            <Empty kind="nothing-yet" title={KIND_EMPTY[kind]} />
          ) : (
            <Stack gap={3}>
              <div className="cap-cluster">
                {ready[kind] ? (
                  <a className="cap-btn" data-variant="primary" href={`${base}/${kind}`}>
                    Download All {recipients[kind].length} as One PDF
                  </a>
                ) : null}
              </div>
              <ul className="divided" aria-label={KIND_TITLES[kind]}>
                {recipients[kind].map((row) => (
                  <li key={row.key} className="row-pad cap-spread">
                    <Stack gap={1}>
                      <strong>{row.name}</strong>
                      <Text as="span" size="small" tone="muted">
                        <RichText as="span" html={row.detail} />
                      </Text>
                    </Stack>
                    {ready[kind] ? (
                      <a
                        className="cap-btn"
                        data-variant="link"
                        data-size="sm"
                        href={`${base}/${kind}?key=${row.key}`}
                      >
                        Download<span className="cap-sr-only"> the certificate for {row.name}</span>
                      </a>
                    ) : null}
                  </li>
                ))}
              </ul>
            </Stack>
          )}
        </Panel>
      ))}
    </AdminPage>
  );
}
