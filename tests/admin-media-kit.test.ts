import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { asRouteContext, refusal, request, setUpRouteHarness } from "./route-harness";
import { buildSvgs } from "../scripts/media-kit-svg";
import { BRAND_COLORS, LOGO_VERSIONS, ZIP_NAME, type Manifest } from "../app/lib/media-kit";

// The Media Kit page in the admin area: its files are made from public/txasm-logo.svg and match the manifest the page
// reads, and only a person who may enter the admin area can open it.
setUpRouteHarness();

const SOURCE = "public/txasm-logo.svg";
const manifest = JSON.parse(readFileSync("app/lib/media-kit-manifest.json", "utf8")) as Manifest;
const read = (name: string) => readFileSync(`public/media-kit/${name}`);

test("the logo source has not changed since the files were made (run npm run build:media-kit)", () => {
  const sha = createHash("sha256").update(readFileSync(SOURCE)).digest("hex");
  assert.equal(
    sha,
    manifest.sourceSha256,
    "public/txasm-logo.svg changed: run `npm run build:media-kit` and commit public/media-kit/ and app/lib/media-kit-manifest.json",
  );
});

test("every file in the manifest exists at its recorded size, and PNGs at their recorded dimensions", () => {
  for (const f of [...manifest.files, manifest.zip]) {
    assert.equal(statSync(`public/media-kit/${f.name}`).size, f.bytes, `${f.name} size`);
    if (!f.name.endsWith(".png")) continue;
    const bytes = read(f.name);
    assert.equal(bytes.readUInt32BE(16), f.width, `${f.name} width`);
    assert.equal(bytes.readUInt32BE(20), f.height, `${f.name} height`);
  }
  assert.equal(manifest.zip.name, ZIP_NAME);
});

test("the SVGs are the script's output for the source and carry no dark-mode style block", () => {
  const svgs = buildSvgs(readFileSync(SOURCE, "utf8"));
  const expected: Record<string, string> = {
    "txasm-logo.svg": svgs.logo,
    "txasm-logo-white.svg": svgs.logoWhite,
    "txasm-logo-navy.svg": svgs.logoNavy,
    "txasm-mark.svg": svgs.mark,
  };
  for (const [name, svg] of Object.entries(expected)) {
    assert.equal(read(name).toString("utf8"), svg, `${name} is out of date`);
    assert.doesNotMatch(svg, /prefers-color-scheme|<style|class=/, `${name} is theme-free`);
  }
});

test("the Media Kit's colors and every file the page links are real", () => {
  const names = new Set(manifest.files.map((f) => f.name));
  for (const version of LOGO_VERSIONS) {
    for (const name of [version.svg, ...version.pngs].filter(Boolean)) {
      assert.ok(names.has(name), `${name} is in the manifest`);
    }
  }
  for (const color of BRAND_COLORS) assert.match(color.hex, /^#[0-9a-f]{6}$/);
  const logo = readFileSync(SOURCE, "utf8");
  assert.ok(logo.includes(BRAND_COLORS[0]!.hex) && logo.includes(BRAND_COLORS[1]!.hex));
});

test("the page opens for an admin and is refused to a signed-out or plain reader", async () => {
  const { loader } = await import("../app/routes/admin.media-kit");
  const context = asRouteContext();
  const load = (who?: string) =>
    loader({ context, params: {}, request: request("/admin/media-kit", who) } as never);

  const signedOut = await refusal(() => load());
  assert.ok(signedOut && signedOut.status >= 300 && signedOut.status < 400);
  assert.equal((await refusal(() => load("reader")))?.status, 403);
  await load("admin");

  // The chair and officer cases belong to requireAdminEntry, which tests/admin-features.test.ts exercises for both pages' guard.
  assert.equal((await refusal(() => load("reader")))?.status, 403);
});
