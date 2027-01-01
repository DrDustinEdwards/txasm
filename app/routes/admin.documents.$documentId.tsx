import { useActionData } from "react-router";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Check, Field, TextField } from "capsomer/react/field";
import { NativeSelect } from "capsomer/react/select-native";
import { Pill } from "capsomer/react/status";
import { Text } from "capsomer/react/text";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import type { Route } from "./+types/admin.documents.$documentId";
import { AdminForm } from "~/components/admin-form";
import { AdminPage } from "~/components/admin-page";
import { ConfirmForm } from "~/components/confirm-form";
import { DangerSection, FieldPair, FormSection } from "~/components/form-layout";
import { refuse, requireArea } from "~/lib/auth.server";
import { NotFoundError, getDataAccess } from "~/lib/data-access";
import { documentAction } from "~/lib/document-actions.server";
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_LABELS,
  IMAGE_MIME_TYPES,
  PDF_MIME_TYPE,
} from "~/lib/document-vocab";
import { errorFor, fieldErrorsOf } from "~/lib/field-errors";
import { pageTitle } from "~/lib/site-meta";
import { SEASONS, SEASON_LABELS } from "~/lib/vocab";

// Only filters the OS dialog; the per-category MIME check in the action is the gate.
const UPLOAD_ACCEPT = [PDF_MIME_TYPE, ...IMAGE_MIME_TYPES].join(",");

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Document"));
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { actor } = await requireArea(request, "content");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const editions = await da.editions.names(actor);
  if (params.documentId === "new") return { doc: null, editions };
  const found = (await da.documents.listAll(actor)).find((d) => d.id === params.documentId);
  if (!found) refuse(new NotFoundError("Not found"), request, "document");
  return {
    editions,
    doc: {
      id: found.id,
      slug: found.slug,
      title: found.title,
      category: found.category,
      status: found.status,
      source: found.source,
      year: found.year,
      season: found.season,
      editor: found.editor,
      editionId: found.editionId,
      hasFile: Boolean(found.r2Key),
    },
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  return documentAction(request, context.get(cloudflareContext).env);
}

export default function AdminDocument({ loaderData }: Route.ComponentProps) {
  const { doc, editions } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const errors = fieldErrorsOf(actionData);
  return (
    <AdminPage
      title={doc ? doc.title : "Upload Document"}
      crumbs={[{ label: "Documents", href: "/admin/documents" }]}
      badges={
        doc ? (
          <span className="cap-cluster">
            <Pill tone={!doc.hasFile ? "crit" : doc.status === "published" ? "ok" : "warn"}>
              {!doc.hasFile ? "No File" : doc.status === "published" ? "Published" : "Draft"}
            </Pill>
            <Pill tone="muted">{doc.source === "generated" ? "Generated" : "Uploaded"}</Pill>
          </span>
        ) : undefined
      }
    >
      <FormStatus status={status} />

      <AdminForm
        intent={doc ? "update" : "create"}
        fields={doc ? { documentId: doc.id } : {}}
        encType={doc ? undefined : "multipart/form-data"}
        submit={doc ? "Save Changes" : "Upload Document"}
        busy={doc ? "Saving..." : "Uploading..."}
        cancelTo="/admin/documents"
        errors={errors}
        post={actionData}
        sticky
      >
        <FormSection title="Details">
          <TextField
            id="title"
            label="Title"
            name="title"
            type="text"
            required
            defaultValue={doc?.title ?? ""}
            error={errorFor(errors, "title")}
          />
          <Field label="Category" id="category">
            <NativeSelect
              name="category"
              defaultValue={doc?.category ?? "newsletter"}
              options={DOCUMENT_CATEGORIES.map((c) => ({
                value: c,
                label: DOCUMENT_CATEGORY_LABELS[c],
              }))}
            />
          </Field>
          <FieldPair>
            <Field label="Season" id="season">
              <NativeSelect
                name="season"
                defaultValue={doc?.season ?? ""}
                options={[
                  { value: "", label: "None" },
                  ...SEASONS.map((s) => ({ value: s, label: SEASON_LABELS[s] })),
                ]}
              />
            </Field>
            <TextField
              id="year"
              label="Year"
              name="year"
              type="number"
              step="1"
              defaultValue={doc?.year ?? ""}
            />
          </FieldPair>
          <TextField
            id="editor"
            label="Editor"
            name="editor"
            type="text"
            defaultValue={doc?.editor ?? ""}
          />
          <Field label="Meeting" id="editionId" help="A linked meeting sets the season and year.">
            <NativeSelect
              name="editionId"
              defaultValue={doc?.editionId ?? ""}
              options={[
                { value: "", label: "Not Linked to a Meeting" },
                ...editions.map((e) => ({ value: e.id, label: e.name })),
              ]}
            />
          </Field>
        </FormSection>

        <FormSection title="Web Address and Publishing">
          <TextField
            id="slug"
            label="Slug"
            name="slug"
            defaultValue={doc?.slug ?? ""}
            help="The last part of the document's web address. Leave it blank to make it from the title."
          />
          <Check
            name="publish"
            defaultChecked={doc ? doc.status === "published" : true}
            label={doc ? "Published" : "Publish Immediately"}
          />
        </FormSection>

        {/* Last, so the upload reader has every other field before the file (document-upload.server.ts). */}
        {doc ? null : (
          <FormSection title="File">
            <Field
              label="File"
              id="file"
              required
              error={errorFor(errors, "file")}
              help="PDF for newsletters, abstract books, and programs; PNG, JPEG, WebP, GIF, or SVG for brand images. Up to 50 MB for PDFs, 5 MB for images."
            >
              <input
                id="file"
                name="file"
                type="file"
                accept={UPLOAD_ACCEPT}
                required
                className="cap-input"
              />
            </Field>
          </FormSection>
        )}
      </AdminForm>

      {doc ? (
        <DangerSection title="Remove This Document">
          <Text size="small" tone="muted">
            Removing {doc.title} deletes its file and its web address. Links to it stop working. It
            cannot be undone.
          </Text>
          <div>
            <ConfirmForm
              intent="remove"
              fields={{ documentId: doc.id }}
              variant="default"
              confirm={{
                title: `Remove ${doc.title}?`,
                body: [
                  "The file is deleted from storage and the document comes off the Documents page. Links to it stop working. This cannot be undone.",
                ],
                action: "Remove Document",
              }}
            >
              Remove Document
            </ConfirmForm>
          </div>
        </DangerSection>
      ) : null}
    </AdminPage>
  );
}
