import { EditDisclosure } from "~/components/hidden-subject";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Check, Field, TextField } from "capsomer/react/field";
import { data, Form, redirect, useActionData } from "react-router";
import { IntentForm, useSending } from "~/components/intent-form";
import { Panel } from "capsomer/react/panel";
import { routerRenderLink } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { Text } from "capsomer/react/text";
import "~/styles/admin-pages.css";
import type { Route } from "./+types/admin.documents";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireAdmin } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import {
  createDocument,
  optionalText,
  seasonValue,
  toCategory,
} from "~/lib/document-upload.server";
import { SEASONS, SEASON_LABELS, newestMeetingFirst } from "~/lib/vocab";
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_LABELS,
  IMAGE_MIME_TYPES,
  PDF_MIME_TYPE,
  type DocumentCategory,
} from "~/lib/document-vocab";
import { AdminPage } from "~/components/admin-page";
import { TabLink, TabsNav } from "capsomer/react/tabs";
import "capsomer/tabs.css";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { formError, optionalId, parseYear, FORM_LIMIT } from "~/lib/form.server";
import { multipartBoundary } from "@dustinedwards/site-runtime/body";
import { ConfirmForm } from "~/components/confirm-form";
import { NativeSelect } from "capsomer/react/select-native";

// Only filters the OS dialog; the per-category MIME check in the action is the gate.
const UPLOAD_ACCEPT = [PDF_MIME_TYPE, ...IMAGE_MIME_TYPES].join(",");

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Documents"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireAdmin(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const filter = toCategory(new URL(request.url).searchParams.get("category"));
  const rows = await da.documents.listAll(actor, filter);
  const documents = rows
    .map((d) => ({
      id: d.id,
      slug: d.slug,
      title: d.title,
      category: d.category,
      status: d.status,
      source: d.source,
      year: d.year,
      season: d.season,
      editor: d.editor,
      editionId: d.editionId,
      fileKind: d.fileKind,
      hasFile: Boolean(d.r2Key),
    }))
    // Defensive: the Brand images tab shows only image files, even if a stray
    // PDF were ever filed under that category.
    .filter((d) => filter !== "brand_image" || d.fileKind === "image");
  const editionRows = await da.editions.list(actor);
  const editions = editionRows.sort(newestMeetingFirst).map((e) => ({ id: e.id, name: e.name }));
  return { documents, editions, filter: filter ?? null };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireAdmin(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);

  try {
    if (multipartBoundary(request.headers.get("Content-Type")))
      return await createDocument(request, env, da, actor);

    const form = await readForm(request, FORM_LIMIT);
    const intent = String(form.get("intent") ?? "");
    if (intent === "remove") {
      const id = String(form.get("documentId") ?? "");
      if (id) {
        await da.documents.remove(actor, id, async (file) => {
          const bucket = file.source === "generated" ? env.BOOKS : env.UPLOADS;
          await bucket.delete(file.r2Key);
        });
      }
      return redirect("/admin/documents");
    }

    if (intent === "update") {
      const id = String(form.get("documentId") ?? "");
      const category = String(form.get("category") ?? "") as DocumentCategory;
      await da.documents.update(actor, id, {
        category,
        title: String(form.get("title") ?? ""),
        year: parseYear(form.get("year")),
        season: seasonValue(form.get("season")),
        editionId: optionalId(form.get("editionId")),
        editor: optionalText(form.get("editor")),
        slug: optionalText(form.get("slug")),
        status: form.get("publish") && category !== "brand_image" ? "published" : "draft",
      });
      return redirect("/admin/documents");
    }
  } catch (error) {
    return formError(error);
  }

  return data({ error: "Unknown action." }, { status: 400 });
}

type Doc = Route.ComponentProps["loaderData"]["documents"][number];
type Edition = Route.ComponentProps["loaderData"]["editions"][number];

function MetaFields({ doc, editions }: { doc?: Doc; editions: Edition[] }) {
  const base = doc ? doc.id : "new";
  return (
    <div className="cap-grid" data-cols="2">
      <TextField
        id={`title-${base}`}
        label="Title"
        name="title"
        type="text"
        required
        defaultValue={doc?.title ?? ""}
      />
      <Field label="Category" id={`category-${base}`}>
        <NativeSelect
          name="category"
          defaultValue={doc?.category ?? "newsletter"}
          options={DOCUMENT_CATEGORIES.map((c) => ({
            value: c,
            label: DOCUMENT_CATEGORY_LABELS[c],
          }))}
        />
      </Field>
      <TextField
        id={`year-${base}`}
        label="Year"
        name="year"
        type="number"
        step="1"
        defaultValue={doc?.year ?? ""}
      />
      <Field label="Season" id={`season-${base}`}>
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
        id={`editor-${base}`}
        label="Editor"
        name="editor"
        type="text"
        defaultValue={doc?.editor ?? ""}
      />
      <Field label="Meeting" id={`edition-${base}`}>
        <NativeSelect
          name="editionId"
          defaultValue={doc?.editionId ?? ""}
          options={[
            { value: "", label: "Not linked to a meeting" },
            ...editions.map((e) => ({ value: e.id, label: e.name })),
          ]}
        />
      </Field>
      <div className="span-2">
        <TextField
          id={`slug-${base}`}
          label="Slug"
          name="slug"
          defaultValue={doc?.slug ?? ""}
          placeholder="fall-1991-newsletter"
          help="Leave blank to make it from the title."
        />
      </div>
    </div>
  );
}

export default function AdminDocuments({ loaderData }: Route.ComponentProps) {
  const { documents, editions, filter } = loaderData;
  const actionData = useActionData<typeof action>();
  const uploading = useSending("create");
  const status = useActionStatus(actionData);

  return (
    <AdminPage title="Documents">
      <FormStatus status={status} />

      <TabsNav aria-label="Filter by category" variant="line" renderLink={routerRenderLink}>
        <TabLink href="/admin/documents" current={!filter}>
          All
        </TabLink>
        {DOCUMENT_CATEGORIES.map((c) => (
          <TabLink key={c} href={`/admin/documents?category=${c}`} current={filter === c}>
            {DOCUMENT_CATEGORY_LABELS[c]}
          </TabLink>
        ))}
      </TabsNav>

      {documents.length === 0 ? (
        <Empty
          kind={filter ? "no-match" : "nothing-yet"}
          title={filter ? "No documents in this category." : "No documents yet."}
        />
      ) : (
        <ul className="divided" aria-label="Documents">
          {documents.map((doc) => (
            <li key={doc.id} className="row-pad">
              <Stack gap={2}>
                <div className="cap-spread">
                  <div className="cap-cluster cap-shrink" data-align="start">
                    {doc.fileKind === "image" && doc.hasFile ? (
                      <img src={`/documents/${doc.slug}/inline`} alt="" className="logo-thumb" />
                    ) : null}
                    <Stack gap={1} className="cap-shrink">
                      <Text weight="strong">{doc.title}</Text>
                      <div className="cap-cluster">
                        <Text as="span" size="small" tone="muted">
                          {[
                            DOCUMENT_CATEGORY_LABELS[doc.category],
                            doc.source === "generated" ? "Generated" : "Uploaded",
                          ].join(" · ")}
                        </Text>
                        {doc.category === "brand_image" ? (
                          <Pill tone="muted">Internal only</Pill>
                        ) : (
                          <Pill tone={doc.status === "published" ? "ok" : "warn"}>
                            {doc.status === "published" ? "Published" : "Draft"}
                          </Pill>
                        )}
                        {doc.hasFile ? null : <Pill tone="crit">No file</Pill>}
                      </div>
                    </Stack>
                  </div>
                  <div className="cap-cluster">
                    {doc.status === "published" ? (
                      <a href={`/documents/${doc.slug}/inline`} target="_blank" rel="noreferrer">
                        View<span className="cap-sr-only"> {doc.title} (opens in a new tab)</span>
                      </a>
                    ) : null}
                    <ConfirmForm
                      intent="remove"
                      fields={{ documentId: doc.id }}
                      label={`Remove ${doc.title}`}
                      confirm={{ title: `Remove ${doc.title}?`, action: "Remove document" }}
                    >
                      Remove
                    </ConfirmForm>
                  </div>
                </div>

                <EditDisclosure label="Edit details" subject={doc.title}>
                  <IntentForm
                    intent="update"
                    fields={{ documentId: doc.id }}
                    submit="Save details"
                    size="sm"
                    gap={4}
                  >
                    <MetaFields doc={doc} editions={editions} />
                    <Check
                      name="publish"
                      defaultChecked={doc.status === "published"}
                      label="Published"
                    />
                  </IntentForm>
                </EditDisclosure>
              </Stack>
            </li>
          ))}
        </ul>
      )}

      <Panel title="Upload a Document" headingId="upload-heading" id="upload-document">
        <Stack as={Form} method="post" encType="multipart/form-data" noValidate>
          <input type="hidden" name="intent" value="create" />
          <MetaFields editions={editions} />
          <Field
            label="File"
            id="file"
            required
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
          <Check name="publish" defaultChecked label="Publish immediately" />
          <div>
            <button type="submit" disabled={uploading} className="cap-btn" data-variant="primary">
              {uploading ? "Uploading..." : "Upload document"}
            </button>
          </div>
        </Stack>
      </Panel>
    </AdminPage>
  );
}
