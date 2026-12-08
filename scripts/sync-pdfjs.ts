// Keeps public/pdfjs the same as the pinned pdfjs-dist package. The viewer (app/islands/pdf-viewer.ts) imports pdf.js
// from /pdfjs at runtime, so no bundle carries it and a Renovate bump of the package alone changed nothing that ships.
//   tsx scripts/sync-pdfjs.ts          copy the package's files into public/pdfjs (run after bumping pdfjs-dist)
//   tsx scripts/sync-pdfjs.ts --check  exit 1 if public/pdfjs differs from the package (CI: npm run check:pdfjs)
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = join(root, "node_modules/pdfjs-dist");
const out = join(root, "public/pdfjs");
const FILES = [
  ["build/pdf.min.mjs", "pdf.min.mjs"],
  ["build/pdf.worker.min.mjs", "pdf.worker.min.mjs"],
];
const DIRS = ["cmaps", "iccs", "standard_fonts", "wasm"];
// The scripting sandbox (QuickJS) is for PDF form scripts, which the viewer does not run, so it is not shipped.
const SKIPPED = /(^|\/)(quickjs|LICENSE_\w*QUICKJS)/;

function files(dir: string, base = dir): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path, base) : [path.slice(base.length + 1)];
  });
}

const pairs: [string, string][] = [
  ...FILES.map(([from, to]): [string, string] => [join(pkg, from), join(out, to)]),
  ...DIRS.flatMap((d) =>
    files(join(pkg, d))
      .filter((f) => !SKIPPED.test(f))
      .map((f): [string, string] => [join(pkg, d, f), join(out, d, f)]),
  ),
];
const version = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8")).version;

if (process.argv.includes("--check")) {
  const expected = new Set(pairs.map(([, to]) => to));
  const stale = pairs
    .filter(([from, to]) => !existsSync(to) || !readFileSync(from).equals(readFileSync(to)))
    .map(([, to]) => to);
  const extra = [
    ...FILES.map(([, to]) => to),
    ...DIRS.flatMap((d) => files(join(out, d)).map((f) => join(d, f))),
  ]
    .map((f) => join(out, f))
    .filter((f) => existsSync(f) && !expected.has(f));
  if (stale.length || extra.length) {
    console.error(
      `public/pdfjs is not pdfjs-dist ${version}: ${stale.length} file(s) differ or are missing, ` +
        `${extra.length} are not in the package. Run: npm run sync:pdfjs`,
    );
    process.exit(1);
  }
  console.log(`public/pdfjs matches pdfjs-dist ${version}`);
} else {
  for (const d of DIRS) rmSync(join(out, d), { recursive: true, force: true });
  for (const [from, to] of pairs) {
    mkdirSync(dirname(to), { recursive: true });
    cpSync(from, to);
  }
  console.log(`public/pdfjs synced from pdfjs-dist ${version} (${pairs.length} files)`);
}
