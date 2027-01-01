import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Text } from "capsomer/react/text";
import { Panel } from "capsomer/react/panel";
import { ButtonLink, Link } from "capsomer/react/link";
import { RichText } from "capsomer/react/trusted-html";
import { Banner } from "capsomer/react/banner";
import { Stack } from "capsomer/react/stack";
import { Empty } from "capsomer/react/empty";
import { Check, Field, TextField } from "capsomer/react/field";
import { NativeSelect } from "capsomer/react/select-native";
import { IntentForm } from "~/components/intent-form";
import { AdminForm } from "~/components/admin-form";
import { FieldPair, FormSection } from "~/components/form-layout";
import { data, useActionData } from "react-router";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { AdminPage } from "~/components/admin-page";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { PageMenu } from "~/components/page-menu";
import { queryList, type ListSpec } from "capsomer/behavior/admin-list";
import type { Route } from "./+types/admin.editions.$editionId.certificates";
import { pageTitle } from "~/lib/site-meta";
import { requireChairEdition, requireChairForm } from "~/lib/auth.server";
import { can } from "~/lib/data-access/core";
import { formError } from "~/lib/form.server";
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import {
  CERTIFICATE_FIELDS,
  CERTIFICATE_KINDS,
  CERTIFICATE_LIMITS,
  certificateReady,
  signersSet,
  type CertificateKind,
} from "~/lib/data-access/certificates";
import { awardHeading, awardSentence } from "~/lib/certificate-wording";
import "~/styles/admin-pages.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Certificates"));
}

/** One certificate of the kind, as a row names it. */
const KIND_NAMES: Record<CertificateKind, string> = {
  presentation: "Presentation",
  award: "Award",
  attendance: "Attendance",
};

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

type Row = { id: string; key: string; kind: CertificateKind; name: string; detail: string };

const PER_PAGE = 25;

/** The table's address: ?q=&show=&sort=&dir=&page=. */
const spec: ListSpec<Row> = {
  search: (row) => `${row.name} ${htmlToText(row.detail)}`,
  filters: [
    {
      key: "show",
      label: "Certificate",
      options: [
        { value: "all", label: "All Certificates", test: () => true },
        ...CERTIFICATE_KINDS.map((kind) => ({
          value: kind,
          label: KIND_TITLES[kind],
          test: (row: Row) => row.kind === kind,
        })),
      ],
    },
  ],
  sorts: { name: (row) => row.name, kind: (row) => CERTIFICATE_KINDS.indexOf(row.kind) },
  sort: { key: "kind", dir: "asc" },
  perPage: PER_PAGE,
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const [{ settings, president, presentations, awards, attendance }, copySources] =
    await Promise.all([
      da.certificates.list(actor, edition.id),
      da.certificates.copySources(actor, edition.id),
    ]);
  const rows: Row[] = [
    ...presentations.map((r) => ({ ...r, kind: "presentation" as const })),
    ...awards.map((r) => ({ ...r, kind: "award" as const })),
    ...attendance.map((r) => ({ ...r, kind: "attendance" as const })),
  ].map((r) => ({
    id: `${r.kind}:${r.key}`,
    key: r.key,
    kind: r.kind,
    name: r.name,
    detail: r.detail,
  }));
  const { matching: _matching, ...list } = queryList(rows, new URL(request.url), spec);
  return {
    edition,
    settings,
    list,
    ready: {
      presentation: certificateReady(settings, "presentation"),
      award: certificateReady(settings, "award"),
      attendance: certificateReady(settings, "attendance"),
    },
    signers: signersSet(settings),
    president,
    editsOfficers: can(actor, "content"),
    counts: {
      presentation: presentations.length,
      award: awards.length,
      attendance: attendance.length,
    },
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
  // The award certificate has its own wording; what is typed here replaces it.
  const defaults =
    kind === "award"
      ? {
          heading: awardHeading(true).replace("\n", " "),
          text: awardSentence(true, "{student}"),
        }
      : null;
  const heading = `${kind}Heading` as const;
  const body = `${kind}Text` as const;
  return (
    <FormSection title={KIND_TITLES[kind]}>
      <TextField
        id={heading}
        name={heading}
        label="Heading"
        defaultValue={settings[heading]}
        maxLength={CERTIFICATE_LIMITS[heading]}
        placeholder={defaults?.heading}
        help={
          defaults
            ? `Leave it empty for the wording shown, or "${awardHeading(false)}" on an award not given for a presentation.`
            : undefined
        }
      />
      <Field
        id={body}
        label="Wording"
        help={`${defaults ? "Leave it empty for the wording shown. " : ""}Put ${CERTIFICATE_FIELDS[kind].map((field) => `{${field}}`).join(", ")} where the recipient's own words go.`}
      >
        <textarea
          id={body}
          name={body}
          rows={4}
          maxLength={CERTIFICATE_LIMITS[body]}
          defaultValue={settings[body]}
          placeholder={defaults?.text}
          className="cap-input"
        />
      </Field>
    </FormSection>
  );
}

export default function Certificates({ loaderData }: Route.ComponentProps) {
  const { edition, settings, ready, signers, president, editsOfficers, list, counts, copySources } =
    loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const base = `/certificates/${edition.id}`;
  const unset = CERTIFICATE_KINDS.filter((kind) => !ready[kind]);
  const downloads = CERTIFICATE_KINDS.filter((kind) => ready[kind] && counts[kind] > 0).map(
    (kind) => ({
      label: `Download All ${KIND_TITLES[kind]} as One PDF`,
      href: `${base}/${kind}`,
    }),
  );

  const columns: AdminListColumn<Row>[] = [
    {
      key: "name",
      header: "Name",
      sortable: true,
      cell: (row) => (
        <>
          {row.name}
          <span className="sub">
            <RichText as="span" html={row.detail} />
          </span>
        </>
      ),
    },
    {
      key: "kind",
      header: "Certificate",
      sortable: true,
      phone: "status",
      cell: (row) => KIND_NAMES[row.kind],
    },
  ];

  // Everything that keeps a certificate from printing right, in one notice.
  const below = <a href="#wording">below</a>;
  const missing = [
    unset.length > 0 ? (
      <>
        {unset.map((kind) => KIND_TITLES[kind]).join(" and ")} cannot be downloaded until their
        heading and wording are filled in {below}.
      </>
    ) : null,
    !signers ? (
      <>
        {president
          ? `Award certificates are signed by ${president}, the president at the time of this meeting. `
          : ""}
        Certificates of presentation and attendance print without a signature line until a signer is
        entered {below}.
      </>
    ) : null,
    !president && !settings.signer1Name.trim() ? (
      <>
        Award certificates print without the president's signature, because no president on the{" "}
        <Link to={editsOfficers ? "/admin/officers" : "/branch-officers"}>Branch Officers</Link>{" "}
        page has term years that cover this meeting.{" "}
        {editsOfficers ? "Add the years there" : "Ask an administrator to add the years"}, or enter
        a first signer {below}.
      </>
    ) : null,
  ].filter(Boolean);

  return (
    <AdminPage
      title="Certificates"
      edition={edition}
      actions={downloads.length > 0 ? <PageMenu label="Download" items={downloads} /> : undefined}
    >
      <FormStatus status={status} />
      {missing.length > 0 ? (
        <Banner tone="warn" title="Not Ready to Print">
          <Stack as="span" gap={2}>
            {missing.map((line, i) => (
              <span key={i}>{line}</span>
            ))}
          </Stack>
        </Banner>
      ) : null}

      <AdminList
        base={`/admin/editions/${edition.id}/certificates`}
        spec={spec}
        view={list}
        columns={columns}
        caption="Certificates"
        noun="certificates"
        searchLabel="Search by Name or Title"
        rowName={(row) => row.name}
        rowAction={(row) =>
          ready[row.kind] ? (
            <ButtonLink to={`${base}/${row.kind}?key=${row.key}`} size="sm" reloadDocument>
              Download<span className="cap-sr-only"> the certificate for {row.name}</span>
            </ButtonLink>
          ) : null
        }
        empty={
          <Empty
            kind="nothing-yet"
            title="No certificate can be printed yet."
            action={
              <Text size="small" tone="muted">
                {CERTIFICATE_KINDS.map((kind) => KIND_EMPTY[kind]).join(" ")}
              </Text>
            }
          />
        }
      />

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

      <div id="wording" />
      <AdminForm
        intent="save"
        submit="Save Wording and Signers"
        busy="Saving..."
        cancelTo={`/admin/editions/${edition.id}`}
        post={actionData}
      >
        {CERTIFICATE_KINDS.map((kind) => (
          <WordingFields key={kind} kind={kind} settings={settings} />
        ))}
        <FormSection
          title="Signers"
          help={`Printed under the wording on every certificate.${president ? ` With no first signer, award certificates carry ${president}, President.` : ""}`}
        >
          <FieldPair>
            <TextField
              id="signer1Name"
              name="signer1Name"
              label="First Signer"
              defaultValue={settings.signer1Name}
              maxLength={CERTIFICATE_LIMITS.signer1Name}
            />
            <TextField
              id="signer1Title"
              name="signer1Title"
              label="First Signer's Title"
              defaultValue={settings.signer1Title}
              maxLength={CERTIFICATE_LIMITS.signer1Title}
            />
          </FieldPair>
          <FieldPair>
            <TextField
              id="signer2Name"
              name="signer2Name"
              label="Second Signer"
              defaultValue={settings.signer2Name}
              maxLength={CERTIFICATE_LIMITS.signer2Name}
            />
            <TextField
              id="signer2Title"
              name="signer2Title"
              label="Second Signer's Title"
              defaultValue={settings.signer2Title}
              maxLength={CERTIFICATE_LIMITS.signer2Title}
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
            When this is on, presenters, award recipients, and attendees can download their own
            certificate from their account.
          </Text>
        </FormSection>
      </AdminForm>
    </AdminPage>
  );
}
