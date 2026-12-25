// The document vocabulary (app/db/schema.ts, document): its categories and statuses, and the file types an upload
// may be, with the size each may reach. Safe on both sides of the server boundary.

export const DOCUMENT_CATEGORIES = [
  "newsletter",
  "abstract_book",
  "program",
  "brand_image",
  "other",
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];
export const DOCUMENT_CATEGORY_LABELS: Record<DocumentCategory, string> = {
  newsletter: "Newsletter",
  abstract_book: "Abstract Book",
  program: "Program",
  // Internal value stays brand_image; only this label may be reworded.
  brand_image: "Brand Images",
  other: "Other",
};

// The viewer's branch: PDF.js for a pdf, a plain <img> for an image.
const DOCUMENT_FILE_KINDS = ["pdf", "image"] as const;
export type DocumentFileKind = (typeof DOCUMENT_FILE_KINDS)[number];

// Accepted upload types: PDF for publications, these images for brand_image. Checked on the server.
export const PDF_MIME_TYPE = "application/pdf";
export const IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/svg+xml",
] as const;

const IMAGE_DOCUMENT_CATEGORIES = ["brand_image"] as const;

export function isImageCategory(category: DocumentCategory): boolean {
  return (IMAGE_DOCUMENT_CATEGORIES as readonly string[]).includes(category);
}

export function allowedMimeTypesForCategory(category: DocumentCategory): readonly string[] {
  return isImageCategory(category) ? IMAGE_MIME_TYPES : [PDF_MIME_TYPE];
}

/** Why a file is refused for a category. */
export const wrongFileType = (category: DocumentCategory) =>
  isImageCategory(category)
    ? "Brand images must be a PNG, JPEG, WebP, GIF, or SVG file."
    : "The file must be a PDF.";

export function fileKindForMime(mime: string): DocumentFileKind {
  return mime === PDF_MIME_TYPE ? "pdf" : "image";
}

const MIME_EXTENSIONS: Record<string, string> = {
  [PDF_MIME_TYPE]: "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
};
export function extensionForMime(mime: string): string {
  return MIME_EXTENSIONS[mime] ?? "bin";
}

const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_PDF_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB
export function maxUploadBytesForKind(kind: DocumentFileKind): number {
  return kind === "image" ? MAX_IMAGE_UPLOAD_BYTES : MAX_PDF_UPLOAD_BYTES;
}

export const DOCUMENT_STATUSES = ["draft", "published"] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];
