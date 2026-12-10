// Writes public/_headers (npm run headers, which every build runs): site-runtime's own file for the txasm registry entry
// (what `site-runtime-headers --site txasm` writes), plus the cache rules for this site's static files that the registry
// does not know. Not edited by hand: change this script and build.
//   Content-hashed or versioned names never change under one address, so they are kept a year and never revalidated:
//   /pdfjs-<version>/ (scripts/sync-pdfjs.ts names the folder for the package version) and /pagedjs/paged.polyfill-<version>.js.
//   Fonts, icons, the share card, the logos and the Media Kit files keep their names when they change, so a browser keeps them five minutes
//   and then asks again with the ETag (a 304 when nothing changed): a deploy reaches returning readers within minutes.
import { writeFileSync } from "node:fs";
import { TDM_RESERVATION_HEADERS } from "@drdustinedwards/site-helpers/robots";
import { txasm } from "@dustinedwards/site-runtime/sites";
import { staticHeaders } from "@dustinedwards/site-runtime/static-site";

const forever = { "Cache-Control": "public, max-age=31536000, immutable" };
const revalidate = { "Cache-Control": "public, max-age=300, must-revalidate" };

const paths: Record<string, Record<string, string>> = {
  ...txasm.assets?.paths,
  "/pdfjs-*": forever,
  "/pagedjs/*": forever,
  "/fonts/*": revalidate,
  "/icon*": revalidate,
  "/favicon.ico": revalidate,
  "/apple-touch-icon.png": revalidate,
  "/og-card.png": revalidate,
  "/txasm-*": revalidate,
  "/media-kit/*": revalidate,
};

const entry = { ...txasm, assets: { ...txasm.assets, paths } };
writeFileSync("public/_headers", staticHeaders(entry, { headers: TDM_RESERVATION_HEADERS }).file);
