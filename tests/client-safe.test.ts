import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

// A module a page imports for the browser must not reach a ".server" module: the build refuses it ("Server-only module
// referenced by client"). The build is the last word; this finds it in a test, and names the chain.
const LIB = join(process.cwd(), "app/lib");
const resolve = (from: string, specifier: string) => {
  const base = specifier.startsWith("~/")
    ? join(process.cwd(), "app", specifier.slice(2))
    : join(dirname(from), specifier);
  return [".ts", ".tsx", "/index.ts"].map((end) => base + end).find(existsSync);
};

function serverChain(file: string, seen = new Set<string>(), path: string[] = []): string[] | null {
  if (seen.has(file)) return null;
  seen.add(file);
  const source = readFileSync(file, "utf8");
  // Value imports only: a type import is erased and reaches nothing.
  for (const match of source.matchAll(/^import\s+(?!type\b)[^;]*?from\s+"([^"]+)";/gms)) {
    const specifier = match[1] ?? "";
    if (!specifier.startsWith(".") && !specifier.startsWith("~/")) continue;
    if (specifier.includes(".server")) return [...path, file, specifier];
    const next = resolve(file, specifier);
    const found = next && serverChain(next, seen, [...path, file]);
    if (found) return found;
  }
  return null;
}

for (const name of ["payment-list-view.ts", "vocab.ts"]) {
  test(`${name} is safe for the browser bundle`, () => {
    assert.equal(serverChain(join(LIB, name)), null);
  });
}

test("the payments list's words are not defined in the mail module", () => {
  const view = readFileSync(join(LIB, "payment-list-view.ts"), "utf8");
  assert.doesNotMatch(view, /payment-notices/);
});
