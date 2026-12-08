// Keeps public/pdfjs-<version> the same as the pinned pdfjs-dist package. The viewer (app/islands/pdf-viewer.ts) imports
// pdf.js from there at runtime, so no bundle carries it and a Renovate bump of the package alone changed nothing that
// ships. The version is in the folder's name, so each version has its own addresses and the files can be cached for a
// year without a visitor ever mixing one version's script with another's worker; app/lib/pdfjs-path.ts holds the
// address, written here.
//   tsx scripts/sync-pdfjs.ts          copy the package's files into public/pdfjs-<version> (run after bumping pdfjs-dist)
//   tsx scripts/sync-pdfjs.ts --check  exit 1 if it differs from the package (CI: npm run check:pdfjs)
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = join(root, "node_modules/pdfjs-dist");
const version = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8")).version;
const folder = `pdfjs-${version}`;
const out = join(root, "public", folder);
const pathFile = join(root, "app/lib/pdfjs-path.ts");
const pathSource = `// Written by scripts/sync-pdfjs.ts (npm run sync:pdfjs): where the viewer finds the pinned pdfjs-dist.\nexport const PDFJS_PATH = "/${folder}/";\n`;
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
  // An older version's folder is left behind by a bump that was not synced.
  const others = readdirSync(join(root, "public")).filter(
    (n) => n.startsWith("pdfjs") && n !== folder,
  );
  const pathStale = !existsSync(pathFile) || readFileSync(pathFile, "utf8") !== pathSource;
  if (stale.length || extra.length || others.length || pathStale) {
    console.error(
      `public/${folder} is not pdfjs-dist ${version}: ${stale.length} file(s) differ or are missing, ` +
        `${extra.length} are not in the package, ${others.length} other pdfjs folder(s) remain` +
        `${pathStale ? ", app/lib/pdfjs-path.ts is out of date" : ""}. Run: npm run sync:pdfjs`,
    );
    process.exit(1);
  }
  console.log(`public/${folder} matches pdfjs-dist ${version}`);
} else {
  for (const name of readdirSync(join(root, "public")).filter((n) => n.startsWith("pdfjs")))
    rmSync(join(root, "public", name), { recursive: true, force: true });
  for (const [from, to] of pairs) {
    mkdirSync(dirname(to), { recursive: true });
    cpSync(from, to);
  }
  writeFileSync(pathFile, pathSource);
  console.log(`public/${folder} synced from pdfjs-dist ${version} (${pairs.length} files)`);
}
