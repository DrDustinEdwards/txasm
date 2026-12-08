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
}: {
  doc: ArchiveDoc;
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
            { label: backTitle, href: basePath },
            { label: doc.title },
          ]}
        />
      }
      download={{ href: `/documents/${doc.slug}/download` }}
      prev={prev}
      next={next}
      collection={backTitle}
      renderLink={routerRenderLink}
    >
      <div
        data-island="pdf-viewer"
        role="region"
        aria-label={`${doc.title}, PDF reader`}
        lang="en"
        className="pdf-region"
      >
        <PdfViewer src={`/documents/${doc.slug}/inline`} title={doc.title} pdfjs={PDFJS_PATH} />
        <p className="pdf-facts cap-muted">
          This is a PDF file
          <span data-pdf-pages>.</span>{" "}
          {scan ? (
            <>
              It is a scan of a printed document, with no text that a screen reader can read or that
              you can search or select. If you need its contents in another form,{" "}
              <a href="/contact">contact us</a>.
            </>
          ) : (
            <>
              Where a page has text, you can select it above. The whole file is under Download the
              PDF; the viewer says so when a page has no text.
            </>
          )}
        </p>
        <p className="cap-muted" role="status" data-pdf-note />
      </div>
    </DocumentViewer>
  );
}
