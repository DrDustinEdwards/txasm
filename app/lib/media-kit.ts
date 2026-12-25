// The Media Kit's facts, in one place for the page (routes/admin.media-kit.tsx), the script that makes the files
// (scripts/build-media-kit.ts) and the test (tests/admin-media-kit.test.ts). Pure data, no server or React imports.
// public/txasm-logo.svg is the one drawing; every file under public/media-kit/ is made from it by `npm run build:media-kit`.

export type BrandColor = {
  name: string;
  hex: string;
  /** Where the page says the color is used. */
  use: string;
};

// Navy: --primary in capsomer's site-txasm.css, and the "TX" fill (.b) in public/txasm-logo.svg.
// Red: --brand-red in app/app.css (light mode), and the "ASM" and mark fill (.r) in public/txasm-logo.svg.
// White: the all-white logo file, for navy and other dark backgrounds.
export const BRAND_COLORS: readonly BrandColor[] = [
  { name: "Navy", hex: "#002868", use: "TX in the logo; the site's primary color" },
  { name: "Red", hex: "#a30e28", use: "ASM and the microscope mark in the logo" },
  { name: "White", hex: "#ffffff", use: "The all-white logo, on navy" },
];

export const NAVY = BRAND_COLORS[0]!.hex;
export const RED = BRAND_COLORS[1]!.hex;
export const WHITE = BRAND_COLORS[2]!.hex;

export function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export type Typeface = { name: string; use: string };

// Inter: --ui and --display (capsomer site-txasm.css, scale.css), loaded in app/root.tsx from @fontsource-variable/inter.
// Source Serif 4: the printed documents (app/lib/book.ts, cover.ts, receipt-html.ts, print-page.ts), files in public/fonts.
export const TYPEFACES: readonly Typeface[] = [
  { name: "Inter", use: "All text and headings on the site" },
  {
    name: "Source Serif 4",
    use: "Printed documents: the abstract book, program covers, receipts, certificates, and badges",
  },
];

// A file in the kit. `name` is the file under public/media-kit/.
export type KitFile = { name: string; bytes: number; width?: number; height?: number };

export type Manifest = {
  /** The one drawing every file is made from. */
  source: string;
  /** SHA-256 of that file's bytes when the files were made; tests/admin-media-kit.test.ts fails when it no longer matches. */
  sourceSha256: string;
  files: KitFile[];
  zip: KitFile;
};

type Background = "white" | "navy";

// The versions the page shows, each on the background it is meant for. `files` are names in the manifest.
export type LogoVersion = {
  id: string;
  title: string;
  alt: string;
  on: Background;
  note: string;
  /** The SVG file, or "" when the version has none. */
  svg: string;
  pngs: string[];
  /** The drawing's own width and height, for the preview's aspect ratio. */
  size: [number, number];
};

export const LOGO_VERSIONS: readonly LogoVersion[] = [
  {
    id: "full",
    alt: "TXASM logo, navy and red",
    title: "Full Logo",
    on: "white",
    note: "Navy and red, for white and light backgrounds.",
    svg: "txasm-logo.svg",
    pngs: ["txasm-logo-2000.png", "txasm-logo-800.png"],
    size: [1723, 403],
  },
  {
    id: "white",
    alt: "TXASM logo, all white",
    title: "Full Logo, White",
    on: "navy",
    note: "All white, for navy and other dark backgrounds.",
    svg: "txasm-logo-white.svg",
    pngs: ["txasm-logo-white-2000.png", "txasm-logo-white-800.png"],
    size: [1723, 403],
  },
  {
    id: "navy",
    alt: "TXASM logo, all navy",
    title: "Full Logo, One Color",
    on: "white",
    note: "All navy, for one-color printing and white backgrounds.",
    svg: "txasm-logo-navy.svg",
    pngs: ["txasm-logo-navy-2000.png", "txasm-logo-navy-800.png"],
    size: [1723, 403],
  },
  {
    id: "mark",
    alt: "TXASM microscope mark, red",
    title: "Microscope Mark",
    on: "white",
    note: "The mark alone, in red.",
    svg: "txasm-mark.svg",
    pngs: ["txasm-mark-1024.png"],
    size: [290, 358],
  },
  {
    id: "avatar",
    alt: "TXASM microscope mark, white on a navy square",
    title: "Social Avatar",
    on: "navy",
    note: "The mark in white on a navy square, for profile pictures.",
    svg: "",
    pngs: ["txasm-avatar-1024.png"],
    size: [1024, 1024],
  },
];

export const MEDIA_KIT_DIR = "/media-kit";
export const ZIP_NAME = "txasm-media-kit.zip";

// The rules in "Using the Logo". 144 px is 1.5 in and 24 px is 0.25 in at the 96 px to an inch of CSS; both are the same
// share of their drawing's width (about 8%). The clear space is the width of the letter T in TX (210 of the full logo's
// 1723.121 units, from the T's path in public/txasm-logo.svg).
export const MIN_FULL_LOGO_PX = 144;
export const MIN_MARK_PX = 24;
