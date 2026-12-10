import { AdminList, type ListColumn } from "~/components/list-view";
import { EditToggle, useOpenRows } from "~/components/row-edit";
import { queryList, type ListSpec } from "~/lib/list-query";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Check, Field, TextField } from "capsomer/react/field";
import { data, Form, redirect, useActionData } from "react-router";
import { IntentForm, useSending } from "~/components/intent-form";
import { Panel } from "capsomer/react/panel";
import { ButtonLink } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import "~/styles/admin-pages.css";
import type { Route } from "./+types/admin.documents";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { createDocument, optionalText, seasonValue } from "~/lib/document-upload.server";
import { SEASONS, SEASON_LABELS } from "~/lib/vocab";
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_LABELS,
  IMAGE_MIME_TYPES,
  PDF_MIME_TYPE,
  type DocumentCategory,
} from "~/lib/document-vocab";
import { AdminPage } from "~/components/admin-page";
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

type DocRow = {
  id: string;
  slug: string;
  title: string;
  category: DocumentCategory;
  status: string;
  source: string;
  year: number | null;
  season: string | null;
  editor: string | null;
  editionId: string | null;
  fileKind: string | null;
  hasFile: boolean;
};

/** The table's address: ?q=&category=&sort=&dir=&page=. */
const spec: ListSpec<DocRow> = {
  search: (row) => `${row.title} ${row.editor ?? ""} ${row.year ?? ""}`,
  filters: [
    {
      key: "category",
      label: "Category",
      options: [
        { value: "all", label: "All Documents", test: () => true },
        ...DOCUMENT_CATEGORIES.map((category) => ({
          value: category,
          label: DOCUMENT_CATEGORY_LABELS[category],
          test: (row: DocRow) => row.category === category,
        })),
      ],
    },
  ],
  sorts: {
    title: (row) => row.title,
    category: (row) => DOCUMENT_CATEGORY_LABELS[row.category],
    // A newer year first when the column is sorted descending; a spring meeting before its fall.
    when: (row) => (row.year === null ? null : row.year * 10 + (row.season === "fall" ? 5 : 0)),
    status: (row) => row.status,
  },
  sort: { key: "category", dir: "asc" },
  perPage: 30,
};

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireArea(request, "content");
  const da = getDataAccess(context.get(cloudflareContext).env);
  const rows = await da.documents.listAll(actor);
  const documents: DocRow[] = rows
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
    // Defensive: a brand image is an image file, even if a stray PDF were ever filed under that category.
    .filter((d) => d.category !== "brand_image" || d.fileKind === "image");
  const editionRows = await da.editions.list(actor);
  const editions = editionRows.map((e) => ({ id: e.id, name: e.name }));
  const { matching: _matching, ...list } = queryList(documents, new URL(request.url), spec);
  return { list, editions };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireArea(request, "content");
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

type Doc = DocRow;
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
            { value: "", label: "Not Linked to a Meeting" },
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
  const { list, editions } = loaderData;
  const actionData = useActionData<typeof action>();
  const uploading = useSending("create");
  const status = useActionStatus(actionData);
  const { open, toggle } = useOpenRows();

  const columns: ListColumn<Doc>[] = [
    {
      key: "title",
      header: "Title",
      sortable: true,
      cell: (doc) => (
        <span className="cap-cluster" data-align="center">
          {doc.fileKind === "image" && doc.hasFile ? (
            <img src={`/documents/${doc.slug}/inline`} alt="" className="logo-thumb" />
          ) : null}
          <span>
            {doc.status === "published" && doc.hasFile ? (
              <a href={`/documents/${doc.slug}/inline`} target="_blank" rel="noreferrer">
                {doc.title}
                <span className="cap-sr-only"> (opens in a new tab)</span>
              </a>
            ) : (
              doc.title
            )}
            <span className="sub">{doc.source === "generated" ? "Generated" : "Uploaded"}</span>
          </span>
        </span>
      ),
    },
    {
      key: "category",
      header: "Category",
      sortable: true,
      drop: 1,
      cell: (doc) => DOCUMENT_CATEGORY_LABELS[doc.category],
    },
    {
      key: "when",
      header: "Issue",
      sortable: true,
      drop: 2,
      phone: "key",
      cell: (doc) =>
        doc.year
          ? `${doc.season ? `${SEASON_LABELS[doc.season as keyof typeof SEASON_LABELS] ?? ""} ` : ""}${doc.year}`
          : "–",
    },
    {
      key: "status",
      header: "Status",
      sortable: true,
      phone: "status",
      cell: (doc) =>
        !doc.hasFile ? (
          <Pill tone="crit">No File</Pill>
        ) : doc.category === "brand_image" ? (
          <Pill tone="muted">Internal Only</Pill>
        ) : (
          <Pill tone={doc.status === "published" ? "ok" : "warn"}>
            {doc.status === "published" ? "Published" : "Draft"}
          </Pill>
        ),
    },
  ];

  return (
    <AdminPage
      title="Documents"
      actions={
        <ButtonLink to="#upload-document" variant="primary">
          Upload a Document
        </ButtonLink>
      }
    >
      <FormStatus status={status} />

      <AdminList
        base="/admin/documents"
        spec={spec}
        view={list}
        columns={columns}
        caption="Documents"
        noun="documents"
        searchLabel="Search Documents"
        rowName={(doc) => doc.title}
        rowAction={(doc) => (
          <EditToggle
            open={open.has(doc.id)}
            onToggle={() => toggle(doc.id)}
            label="Edit"
            subject={doc.title}
          />
        )}
        rowDetail={(doc) =>
          open.has(doc.id) ? (
            <Stack gap={4}>
              <IntentForm
                intent="update"
                fields={{ documentId: doc.id }}
                submit="Save Details"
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
              <div>
                <ConfirmForm
                  intent="remove"
                  fields={{ documentId: doc.id }}
                  variant="default"
                  confirm={{ title: `Remove ${doc.title}?`, action: "Remove Document" }}
                >
                  Remove<span className="cap-sr-only"> {doc.title}</span>
                </ConfirmForm>
              </div>
            </Stack>
          ) : null
        }
        empty={<Empty kind="nothing-yet" title="No documents yet." />}
      />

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
          <Check name="publish" defaultChecked label="Publish Immediately" />
          <div>
            <button type="submit" disabled={uploading} className="cap-btn" data-variant="primary">
              {uploading ? "Uploading..." : "Upload Document"}
            </button>
          </div>
        </Stack>
      </Panel>
    </AdminPage>
  );
}
