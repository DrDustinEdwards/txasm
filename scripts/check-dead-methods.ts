// knip checks exports, not the methods of the objects data-access exports, so a method nobody calls (setNote was one)
// survives it. This lists every method of a data-access module that no file in app/, workers/, scripts/ or tests/
// mentions as `.name` or `name:`; exit 1 if there is one. A method a library calls through an interface (the media
// store, which site-api drives) is named in INTERFACE_METHODS.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const INTERFACE_METHODS = new Set([
  "byHash",
  "writeAtRev",
  "follow",
  "addRevision",
  "keepCopy",
  "changedSince",
]);
const root = new URL("..", import.meta.url).pathname;

function sources(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sources(path);
    return /\.(ts|tsx|mjs)$/.test(entry.name) ? [path] : [];
  });
}

const all = ["app", "workers", "scripts", "tests"]
  .flatMap(sources)
  .filter((path) => !path.endsWith("check-dead-methods.ts"))
  .map((path) => readFileSync(join(root, path), "utf8"))
  .join("\n");

const dead: string[] = [];
for (const file of sources("app/lib/data-access")) {
  const text = readFileSync(join(root, file), "utf8");
  for (const match of text.matchAll(/^ {4}(?:async )?([a-z_]\w*)\s*[(<]/gm)) {
    const name = match[1] ?? "";
    if (["constructor", "super", "if", "for", "while", "switch", "catch", "return"].includes(name))
      continue;
    if (INTERFACE_METHODS.has(name)) continue;
    if (!new RegExp(`[.\\]]${name}\\b|\\b${name}\\s*[,}:]`).test(all))
      dead.push(`${file}: ${name}`);
  }
}
if (dead.length) {
  console.error(`Data-access methods nothing calls:\n  ${dead.join("\n  ")}`);
  process.exit(1);
}
console.log("every data-access method is called");
