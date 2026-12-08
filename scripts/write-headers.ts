// Writes public/_headers (npm run headers, which every build runs): site-runtime's own file for the txasm registry entry
// (what `site-runtime-headers --site txasm` writes), plus the cache rules for this site's static files that the registry
// does not know. Not edited by hand: change this script and build.
//   Content-hashed or versioned names never change under one address, so they are kept a year and never revalidated:
//   /pdfjs-<version>/ (scripts/sync-pdfjs.ts names the folder for the package version) and /pagedjs/paged.polyfill-<version>.js.
//   Fonts and icons keep their names when they change, so a week and a day: a visitor sees a new one soon, and still does
//   not ask again on every page.
import { writeFileSync } from "node:fs";
import { TDM_RESERVATION_HEADERS } from "@drdustinedwards/site-helpers/robots";
import { txasm } from "@dustinedwards/site-runtime/sites";
import { staticHeaders } from "@dustinedwards/site-runtime/static-site";

const forever = { "Cache-Control": "public, max-age=31536000, immutable" };
const week = { "Cache-Control": "public, max-age=604800" };
const day = { "Cache-Control": "public, max-age=86400" };

const paths: Record<string, Record<string, string>> = {
  ...txasm.assets?.paths,
  "/pdfjs-*": forever,
  "/pagedjs/*": forever,
  "/fonts/*": week,
  "/icon*": day,
  "/favicon.ico": day,
  "/apple-touch-icon.png": day,
  "/og-card.png": day,
  "/txasm-*": day,
};

const entry = { ...txasm, assets: { ...txasm.assets, paths } };
writeFileSync("public/_headers", staticHeaders(entry, { headers: TDM_RESERVATION_HEADERS }).file);
