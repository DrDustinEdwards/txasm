import { Fragment } from "react";
import "capsomer/breadcrumb.css";
import { Breadcrumb } from "capsomer/react/breadcrumb";
import { DocumentViewer, type PagerDoc } from "capsomer/react/document-archive";
import { routerRenderLink } from "capsomer/react/link";
import { PdfViewer } from "capsomer/react/pdf-viewer";
import { PDFJS_PATH } from "~/lib/pdfjs-path";
import type { ArchiveDoc } from "~/lib/document-nav";
import { isScannedDocument } from "~/lib/pdf-text";

export function ArchiveDocument({
  doc,
  basePath,
  backTitle,
  prev,
  next,
  bytes = null,
  related = [],
  crumbs,
  kind,
}: {
  doc: ArchiveDoc;
  /** The file's size, shown beside Download with its format. */
  bytes?: number | null;
  /** The same meeting's abstracts and other document. */
  related?: Array<{ label: string; href: string }>;
  /** A meeting's document: the breadcrumb goes through its meeting (Meetings, the meeting), ending with `kind`. */
  crumbs?: Array<{ label: string; href: string }>;
  kind?: string;
  basePath: string;
  backTitle: string;
  prev: PagerDoc | null;
  next: PagerDoc | null;
}) {
  const scan = isScannedDocument(doc.slug);
  return (
    <DocumentViewer
      title={doc.title}
      before={
        <Breadcrumb
          renderLink={routerRenderLink}
          items={[
            { label: "Home", href: "/" },
            ...(crumbs ?? [{ label: backTitle, href: basePath }]),
            { label: (crumbs && kind) || doc.title },
          ]}
        />
      }
      download={{ href: `/documents/${doc.slug}/download`, label: "Download", bytes }}
      open={{ href: `/documents/${doc.slug}/inline` }}
      prev={prev}
      next={next}
      collection={backTitle}
      renderLink={routerRenderLink}
    >
      {related.length > 0 ? (
        <p className="docview-related">
          {related.map((r, i) => (
            <Fragment key={r.href}>
              {/* The space keeps the labels apart in the page's Markdown copy, which reads no CSS. */}
              {i > 0 ? " " : null}
              <span>{routerRenderLink({ href: r.href, children: r.label })}</span>
            </Fragment>
          ))}
        </p>
      ) : null}
      <div
        data-island="pdf-viewer"
        role="region"
        aria-label={`${doc.title}, PDF reader`}
        lang="en"
        className="pdf-region"
      >
        <PdfViewer
          src={`/documents/${doc.slug}/inline`}
          title={doc.title}
          pdfjs={PDFJS_PATH}
          link={false}
        />
        {/* The reader's own bar counts the pages and Download names the format and size; a scan says what it lacks. */}
        {scan ? (
          <p className="pdf-facts cap-muted">
            A scan of a printed document, with no text that a screen reader can read or that you can
            search or select. If you need its contents in another form,{" "}
            <a href="/contact">contact us</a>.
          </p>
        ) : null}
        <p className="cap-muted" role="status" data-pdf-note />
      </div>
    </DocumentViewer>
  );
}
