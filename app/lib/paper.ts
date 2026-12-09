// The paper every document the site prints is laid out on: US Letter, the size the meeting prints on. The CSS @page size,
// the page boxes the documents draw and the PDF renderer's format all read it from here.
export const PAPER = {
  /** The CSS @page size keyword. */
  css: "letter",
  /** Browser Rendering's (Puppeteer's) name for it. */
  pdfFormat: "Letter",
  /** Portrait width and height, as CSS lengths. */
  width: "8.5in",
  height: "11in",
} as const;

/** The @page size of a document on the paper, turned on its side for a certificate. */
export const pageSize = (landscape = false) => `${PAPER.css}${landscape ? " landscape" : ""}`;
