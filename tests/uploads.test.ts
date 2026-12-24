import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDocumentHeaders, documentCacheControl } from "../app/lib/document-headers";
import { sanitizeBody, sanitizeTitle } from "../app/lib/richtext";
import { DOCUMENT_CATEGORIES, isImageCategory } from "../app/lib/document-vocab";

test("an abstract keeps only italic in its title, and italic, superscript and subscript in its body", () => {
  assert.equal(
    sanitizeBody(
      '<p>H<sub>2</sub>O at 10<sup>3</sup> in <em>E. coli</em> <strong>b</strong><script>alert(1)</script><a href="https://example.com">l</a><img src=x onerror=alert(1)></p>',
    ),
    "H<sub>2</sub>O at 10<sup>3</sup> in <em>E. coli</em> bl",
  );
  assert.equal(
    sanitizeTitle("<em>E. coli</em> 10<sup>3</sup> CO<sub>2</sub> <strong>x</strong>"),
    "<em>E. coli</em> 10<sup>3</sup> CO<sub>2</sub> x",
  );
});

test("an image is served sandboxed and nosniff, and a PDF is left for the browser's viewer", () => {
  const image = new Headers();
  applyDocumentHeaders(image, "image");
  assert.equal(image.get("X-Content-Type-Options"), "nosniff");
  assert.match(image.get("Content-Security-Policy") ?? "", /^sandbox;.*default-src 'none'/);

  const pdf = new Headers();
  applyDocumentHeaders(pdf, "pdf");
  assert.equal(pdf.get("Content-Security-Policy"), null);
});

test("the stored category value brand_image keeps its name", () => {
  // Saved rows hold this value; only its label may be reworded.
  assert.ok((DOCUMENT_CATEGORIES as readonly string[]).includes("brand_image"));
  assert.ok(isImageCategory("brand_image"));
});

test("a published document may be kept five minutes; drafts and brand images are not kept", () => {
  assert.equal(
    documentCacheControl({ status: "published", category: "newsletter" }),
    "public, max-age=300",
  );
  assert.equal(documentCacheControl({ status: "draft", category: "newsletter" }), undefined);
  assert.equal(documentCacheControl({ status: "published", category: "brand_image" }), undefined);
});

test("archive and category lookups ignore what every object inherits", async () => {
  const { archiveCategory, categoryPath } = await import("../app/lib/document-nav");
  for (const name of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"]) {
    assert.equal(archiveCategory(name), undefined, name);
    assert.equal(categoryPath(name), undefined, name);
  }
  assert.equal(archiveCategory("programs"), "program");
  assert.equal(archiveCategory("abstract-books"), "abstract_book");
  assert.equal(categoryPath("newsletter")?.basePath, "/newsletters");
});
