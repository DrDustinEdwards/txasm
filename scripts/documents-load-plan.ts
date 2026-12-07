// Plans the production load of the old site's program and abstract-book PDFs (scripts/seed-data/documents-live.json).
// It uploads and writes nothing itself: it prints the two things to run, so each step is seen first.
//
//   npx tsx scripts/documents-load-plan.ts <folder of the PDFs> <out folder>
//
// <out>/put-objects.ps1 copies each PDF to the txasm-uploads R2 bucket under documents/<id>.pdf, and <out>/load.sql
// inserts the published document rows (idempotent: a slug already there is skipped). Run the .ps1 first, then
//   npx wrangler d1 execute txasm --remote --file <out>/load.sql
// A row without its object would be a broken link, which is why the objects go first. Newsletters are already loaded.

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { argv, exit } from "node:process";

const [dirArg, outArg] = argv.slice(2);
if (!dirArg || !outArg) {
  console.error("Usage: npx tsx scripts/documents-load-plan.ts <folder of PDFs> <out folder>");
  exit(1);
}
const dir = resolve(dirArg);
const out = resolve(outArg);
type LiveDocument = {
  slug: string;
  category: string;
  title: string;
  year: number;
  season: string;
  file: string;
};
const { documents } = JSON.parse(
  readFileSync(join(import.meta.dirname, "seed-data/documents-live.json"), "utf8"),
) as { documents: LiveDocument[] };

const missing = documents.filter((d) => !existsSync(join(dir, d.file)));
if (missing.length > 0) {
  console.error(
    `Missing ${missing.length} file(s) in ${dir}: ${missing.map((d) => d.file).join(", ")}`,
  );
  exit(1);
}

const now = Date.now();
const sql = [];
const puts = [];
for (const d of documents) {
  const id = randomUUID();
  const key = `documents/${id}.pdf`;
  puts.push(
    `npx wrangler r2 object put "txasm-uploads/${key}" --file "${join(dir, d.file)}" --content-type application/pdf --remote`,
  );
  const q = (s: string | number) => `'${String(s).replaceAll("'", "''")}'`;
  sql.push(
    `INSERT INTO document (id, category, status, source, title, year, season, r2_key, file_name, slug, sort_order, created_at, updated_at, mime_type, file_kind) SELECT ${q(id)}, ${q(d.category)}, 'published', 'uploaded', ${q(d.title)}, ${d.year}, ${q(d.season)}, ${q(key)}, ${q(d.file)}, ${q(d.slug)}, 0, ${now}, ${now}, 'application/pdf', 'pdf' WHERE NOT EXISTS (SELECT 1 FROM document WHERE slug = ${q(d.slug)});`,
  );
}
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "put-objects.ps1"), `${puts.join("\n")}\n`);
writeFileSync(join(out, "load.sql"), `${sql.join("\n")}\n`);
console.log(`${documents.length} documents planned in ${out}`);
