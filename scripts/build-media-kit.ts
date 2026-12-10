// Makes the Media Kit files under public/media-kit/ and app/lib/media-kit-manifest.json from public/txasm-logo.svg
// (npm run build:media-kit). Run it after any change to that file and commit the result: tests/admin-media-kit.test.ts
// fails when the recorded hash of the source no longer matches it.
//
// The SVGs are made by scripts/media-kit-svg.ts. The PNGs are drawn from them in Chromium through Playwright (not a
// dependency of this repo: it takes the copy installed on the machine, so set NODE_PATH to its node_modules when
// Node cannot find it), at a device scale factor of 1 with a transparent background. The zip is written here with
// node:zlib, stored in a fixed order with a fixed date so the same files always make the same zip.
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { crc32, deflateRawSync } from "node:zlib";
import { ZIP_NAME, type KitFile, type Manifest } from "../app/lib/media-kit";
import { buildSvgs } from "./media-kit-svg";

const SOURCE = "public/txasm-logo.svg";
const OUT = "public/media-kit";
const MANIFEST = "app/lib/media-kit-manifest.json";

// Just what this script uses of Playwright.
type Page = {
  setViewportSize(size: { width: number; height: number }): Promise<void>;
  setContent(html: string): Promise<void>;
  screenshot(options: { omitBackground: boolean; type: "png" }): Promise<Buffer>;
};
type Browser = {
  newPage(options: { deviceScaleFactor: number }): Promise<Page>;
  close(): Promise<void>;
};
type Playwright = { chromium: { launch(): Promise<Browser> } };

const require = createRequire(import.meta.url);
// Named in a variable so Knip does not list it as a missing dependency.
const PLAYWRIGHT = "playwright";
const { chromium } = require(PLAYWRIGHT) as Playwright;

const source = readFileSync(SOURCE);
const sha = createHash("sha256").update(source).digest("hex");
const svgs = buildSvgs(source.toString("utf8"));
const [logoW, logoH] = (/viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(source.toString("utf8")) ?? [])
  .slice(1)
  .map(Number) as [number, number];

// name -> bytes, in the order the zip lists them.
const made = new Map<string, Buffer>();
const sizes = new Map<string, { width: number; height: number }>();

function addSvg(name: string, svg: string) {
  made.set(name, Buffer.from(svg));
}

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });

async function addPng(name: string, svg: string, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.setContent(
    `<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block;width:${width}px;height:${height}px}</style>${svg.replace(/^<\?xml[^>]*\?>\s*/, "")}`,
  );
  const bytes = await page.screenshot({ omitBackground: true, type: "png" });
  made.set(name, bytes);
  sizes.set(name, { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) });
}

try {
  const logos = [
    ["txasm-logo", svgs.logo],
    ["txasm-logo-white", svgs.logoWhite],
    ["txasm-logo-navy", svgs.logoNavy],
  ] as const;
  for (const [base, svg] of logos) {
    addSvg(`${base}.svg`, svg);
    for (const width of [2000, 800]) {
      await addPng(`${base}-${width}.png`, svg, width, Math.round((width * logoH) / logoW));
    }
  }
  addSvg("txasm-mark.svg", svgs.mark);
  await addPng("txasm-mark-1024.png", svgs.markSquare, 1024, 1024);
  await addPng("txasm-avatar-1024.png", svgs.avatar, 1024, 1024);
} finally {
  await browser.close();
}

// A zip of the files above: deflated SVGs, stored PNGs, one fixed date (1980-01-01).
function zip(entries: Map<string, Buffer>): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of [...entries].sort(([a], [b]) => a.localeCompare(b))) {
    const nameBytes = Buffer.from(name);
    const packed = name.endsWith(".svg") ? deflateRawSync(data, { level: 9 }) : data;
    const method = packed === data ? 0 : 8;
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    locals.push(local, nameBytes, packed);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    local.copy(entry, 6, 4, 30);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBytes);
    offset += local.length + nameBytes.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.size, 8);
  end.writeUInt16LE(entries.size, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const zipBytes = zip(made);

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
for (const [name, data] of made) writeFileSync(`${OUT}/${name}`, data);
writeFileSync(`${OUT}/${ZIP_NAME}`, zipBytes);

const files: KitFile[] = [...made].map(([name, data]) => ({
  name,
  bytes: data.length,
  ...sizes.get(name),
}));
const manifest: Manifest = {
  source: "txasm-logo.svg",
  sourceSha256: sha,
  files,
  zip: { name: ZIP_NAME, bytes: zipBytes.length },
};
writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`${files.length} files and ${ZIP_NAME} in ${OUT}; source ${sha.slice(0, 12)}`);
