// The PDF viewer's island (devkit's startIslands, app/site.ts): on a document page, which sends no React, it starts
// Capsomer's viewer behavior on the markup components/archive-document.tsx renders, and adds PDF.js's own text layer
// over the canvas, so the page's text can be selected, found and read by assistive technology when the PDF has text.
// PDF.js is self-hosted under /public/pdfjs-<version> (app/lib/pdfjs-path.ts) and imported from there at runtime, so no bundle pulls it in.
//
// Capsomer's behavior keeps its PDF.js document to itself, so this loads the file a second time (the browser's
// cache serves it) and follows the viewer's own readouts ("Page 3 of 43", "120%") to draw the matching page's text.
import { enhance } from "capsomer/behavior/pdf-viewer";
import { NO_TEXT_PAGE, pageHasText, pagesLabel, parseViewer } from "~/lib/pdf-text";
import { PDFJS_PATH } from "~/lib/pdfjs-path";

interface TextLayerHandle {
  render(): Promise<void>;
  cancel(): void;
  textContentItemsStr: string[];
}
interface PdfPage {
  getViewport(o: { scale: number }): unknown;
  streamTextContent(): unknown;
}
interface PdfDoc {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
}
interface PdfJs {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(o: Record<string, unknown>): { promise: Promise<PdfDoc> };
  TextLayer: new (o: {
    textContentSource: unknown;
    container: HTMLElement;
    viewport: unknown;
  }) => TextLayerHandle;
}

export default function pdfViewer(host: Element) {
  enhance();
  const root = host.querySelector<HTMLElement>('[data-cap="pdf-viewer"]');
  if (root) void addTextLayer(root, host);
}

async function addTextLayer(root: HTMLElement, host: Element) {
  const status = root.querySelector<HTMLElement>("[data-pdf='status']");
  const zoom = root.querySelector<HTMLElement>("[data-pdf='zoom']");
  const canvas = root.querySelector<HTMLCanvasElement>(".cap-pdf-page canvas");
  const pages = host.querySelector<HTMLElement>("[data-pdf-pages]");
  const note = host.querySelector<HTMLElement>("[data-pdf-note]");
  const url = root.dataset.src;
  if (!status || !zoom || !canvas || !url) return;

  // The canvas goes inside a stage the text layer is laid over, sized to the canvas, so a canvas the page shrinks
  // to fit keeps its text aligned (the layer is scaled to match below).
  const stage = document.createElement("div");
  stage.className = "pdf-stage";
  canvas.parentNode?.insertBefore(stage, canvas);
  stage.appendChild(canvas);

  const base = new URL((root.dataset.pdfjs ?? PDFJS_PATH).replace(/\/?$/, "/"), document.baseURI)
    .href;
  let doc: PdfDoc;
  let pdfjs: PdfJs;
  try {
    pdfjs = (await import(/* @vite-ignore */ `${base}pdf.min.mjs`)) as PdfJs;
    pdfjs.GlobalWorkerOptions.workerSrc = `${base}pdf.worker.min.mjs`;
    doc = await pdfjs.getDocument({
      url,
      wasmUrl: `${base}wasm/`,
      iccUrl: `${base}iccs/`,
      standardFontDataUrl: `${base}standard_fonts/`,
      cMapUrl: `${base}cmaps/`,
      cMapPacked: true,
    }).promise;
  } catch {
    return; // Capsomer's viewer shows its own "could not load" message and the link to the file.
  }
  if (pages) pages.textContent = ` of ${pagesLabel(doc.numPages)}.`;

  let layer: HTMLElement | undefined;
  let task: TextLayerHandle | undefined;
  let ticket = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const clear = () => {
    task?.cancel();
    task = undefined;
    layer?.remove();
    layer = undefined;
  };
  const fit = () => {
    if (!layer || !canvas.width) return;
    layer.style.setProperty("--fit", String(canvas.clientWidth / canvas.width));
  };

  async function draw() {
    const view = parseViewer(status!.textContent ?? "", zoom!.textContent ?? "");
    if (!view || !stage.contains(canvas)) return;
    const mine = ++ticket;
    try {
      const page = await doc.getPage(view.page);
      if (mine !== ticket) return;
      clear();
      stage.style.setProperty("--scale-factor", String(view.scale));
      const el = document.createElement("div");
      el.className = "textLayer";
      el.lang = "en";
      stage.appendChild(el);
      layer = el;
      const t = new pdfjs.TextLayer({
        textContentSource: page.streamTextContent(),
        container: el,
        viewport: page.getViewport({ scale: view.scale }),
      });
      task = t;
      await t.render();
      if (mine !== ticket) return;
      fit();
      if (note) {
        note.textContent = pageHasText(t.textContentItemsStr) ? "" : NO_TEXT_PAGE;
      }
    } catch (error) {
      // A layer canceled by the next page or zoom rejects: nothing to undo.
      if (error instanceof Error && error.name === "AbortException") return;
      clear();
    }
  }

  // A page or zoom change drops the old text at once (it would be the wrong page for a moment) and draws the new
  // page's text once the readouts settle.
  const schedule = () => {
    ++ticket;
    clear();
    if (note) note.textContent = "";
    clearTimeout(timer);
    timer = setTimeout(() => void draw(), 120);
  };
  const readouts = new MutationObserver(schedule);
  readouts.observe(status, { childList: true, characterData: true, subtree: true });
  readouts.observe(zoom, { childList: true, characterData: true, subtree: true });
  new ResizeObserver(fit).observe(canvas);
  schedule();
}
