import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { queryList, type ListSpec } from "capsomer/behavior/admin-list";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { useActionData } from "react-router";
import { ButtonLink } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import "~/styles/admin-pages.css";
import type { Route } from "./+types/admin.documents";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { documentAction } from "~/lib/document-actions.server";
import { SEASON_LABELS } from "~/lib/vocab";
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_LABELS,
  type DocumentCategory,
} from "~/lib/document-vocab";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";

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
  const { matching: _matching, ...list } = queryList(documents, new URL(request.url), spec);
  return { list };
}

export async function action({ request, context }: Route.ActionArgs) {
  return documentAction(request, context.get(cloudflareContext).env);
}

type Doc = DocRow;

export default function AdminDocuments({ loaderData }: Route.ComponentProps) {
  const { list } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());

  const columns: AdminListColumn<Doc>[] = [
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
        <ButtonLink to="/admin/documents/new" variant="primary">
          Upload Document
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
          <ButtonLink to={`/admin/documents/${doc.id}`} size="sm">
            Edit<span className="cap-sr-only"> {doc.title}</span>
          </ButtonLink>
        )}
        empty={<Empty kind="nothing-yet" title="No documents yet." />}
      />
    </AdminPage>
  );
}
