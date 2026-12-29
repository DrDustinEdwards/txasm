import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The abstract-book PDF parser (scripts/parsers/parse-abstract-book.py) on a small PDF made here. It needs python3 with
// PyMuPDF; a machine without them skips the test, as the app itself does not use them. CI installs PyMuPDF
// (.github/workflows/ci.yml), so there a missing import fails: the parser's one test never skips on the gate.
const python = spawnSync("python3", ["-W", "ignore", "-c", "import pymupdf"], { encoding: "utf8" });
const available = python.status === 0;
if (!available && process.env.CI) throw new Error(`PyMuPDF is missing in CI: ${python.stderr}`);

const MAKE_PDF = `
import sys, pymupdf
d = pymupdf.open(); p = d.new_page()
y = 80
def line(text, font="helv", size=11):
    global y
    p.insert_text((72, y), text, fontname=font, fontsize=size); y += 16
line("Medical Microbiology", "hebo", 14)
# the code, the title and an italic organism name are separate bold spans (own size or font) on one line
x = 72
for text, font, size in (("UO1", "hebo", 10), (" A study of ", "hebo", 12), ("Vibrio", "hebi", 12), (" ", "hebi", 12), ("cholerae", "hebi", 12)):
    p.insert_text((x, y), text, fontname=font, fontsize=size); x += pymupdf.get_text_length(text, font, size)
y += 16
line("Ana Lopez, John Smith, Jr., Wei Chen")
line("1Rice University")
line("We studied bacteria.")
d.save(sys.argv[1])
`;

test(
  "the parser reads a PDF, keeps spaces in italics, and keeps a Jr. with its author",
  { skip: !available },
  () => {
    const dir = mkdtempSync(join(tmpdir(), "abstract-book-"));
    const pdf = join(dir, "book.pdf");
    const out = join(dir, "book.json");
    const made = spawnSync("python3", ["-W", "ignore", "-c", MAKE_PDF, pdf], { encoding: "utf8" });
    assert.equal(made.status, 0, made.stderr);
    const ran = spawnSync(
      "python3",
      ["-W", "ignore", "scripts/parsers/parse-abstract-book.py", pdf, out],
      {
        encoding: "utf8",
      },
    );
    assert.equal(ran.status, 0, ran.stderr);
    const result = JSON.parse(readFileSync(out, "utf8")) as {
      abstracts: Array<{ code: string; title_html: string; authors: Array<{ name: string }> }>;
    };
    assert.equal(result.abstracts.length, 1);
    const [abstract] = result.abstracts;
    assert.equal(abstract.code, "UO1");
    assert.match(abstract.title_html, /<em>Vibrio cholerae<\/em>/);
    assert.deepEqual(
      abstract.authors.map((a) => a.name),
      ["Ana Lopez", "John Smith, Jr.", "Wei Chen"],
    );
    writeFileSync(out, "");
  },
);
