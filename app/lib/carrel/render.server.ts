// A page body's render (Prelum, assertSafe on) with its library pictures, and the re-render a changed file needs.
//
// VERSIONS. Every address a page writes for a library picture carries the file's version (`v=`, the first 12
// characters of its bytes' sha256, site-runtime ./image): its sizes, its link to the original and its share image. The
// route caches a versioned address for a year, so a replace, a turn, a revert or a shrink must move the pages to the new
// version, or a browser keeps the old picture for that year. The page's stored html is what holds the addresses, so
// the media writes call rerenderUsing, which renders each page that shows the file again from its published source.
//
// PLACEHOLDERS. A picture shows site-api's stored placeholder and main color while it loads: Prelum writes them on the
// img (has-lqip, sized by Capsomer's picture.css), and the policy allows data: images for them (security-headers.ts).
import { RefusedError } from "@dustinedwards/site-api";
import { keyOfAddress, keysAtAddresses } from "@dustinedwards/site-runtime/image";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { getCarrelMedia, getCarrelPages, type MediaRow } from "../data-access";
import { MEDIA_ADDRESS, images, mediaPath } from "../media/images";
import { parseSource } from "./source";

export const versionedPath = (row: Pick<MediaRow, "key" | "sha256">) =>
  images.url(mediaPath(row.key), { version: row.sha256 });

/**
 * The library pictures a page body names, sized for the reading column: Prelum's image resolver (the width, height
 * and placeholder the img carries) and its media options (the srcset, the AVIF and WebP sources and the link to the
 * original). A src that is not a library file is refused, which refuses the render.
 */
async function libraryImages(env: Env, body: string, use: "content" | "card") {
  const rows = new Map(
    (await getCarrelMedia(env).many([...keysAtAddresses(body, MEDIA_ADDRESS)])).map((row) => [
      row.key,
      row,
    ]),
  );
  const rowOf = (src: string) => {
    const key = keyOfAddress(src, MEDIA_ADDRESS);
    return key ? rows.get(key) : undefined;
  };
  const attributesOf = (row: MediaRow) =>
    images.attributes(
      {
        src: mediaPath(row.key),
        width: row.width,
        height: row.height,
        focus: row.focus,
        version: row.sha256,
        placeholder: row.placeholder,
        color: row.color,
      },
      use,
    );
  return {
    async resolveImage(src: string) {
      const row = rowOf(src);
      if (!row)
        throw new Error(
          `${src} is not in the media library. Pages show library pictures only: upload it in Carrel first.`,
        );
      const attrs = attributesOf(row);
      if (!attrs.width || !attrs.height) return null;
      // Only where site-runtime would show one (a JPEG, WebP or AVIF): a PNG or GIF may be clear in places.
      return {
        width: attrs.width,
        height: attrs.height,
        ...(attrs.background && row.placeholder ? { placeholder: row.placeholder } : {}),
      };
    },
    media: {
      keyOf: (src: string) => keyOfAddress(src, MEDIA_ADDRESS),
      imageProps(src: string) {
        const row = rowOf(src);
        const attrs = row ? attributesOf(row) : null;
        if (!row || !attrs?.srcset) return null;
        return {
          // The img's own address carries the version too, so no copy of it outlives the file.
          src: attrs.src,
          srcSet: attrs.srcset,
          sizes: attrs.sizes,
          href: versionedPath(row),
          sources: attrs.sources.map((s) => ({ type: s.type, srcSet: s.srcset })),
        };
      },
    },
  };
}

/** Prelum's render without math (`$` is text, so no KaTeX in the upload), loaded on first use so the public routes never parse it. */
// The home page opens with the meeting band, whose picture is the page's largest (home.tsx), and its body's pictures
// are a row of cards under it: none is loaded ahead of the band's, and none waits for layout on a wide screen, where
// the row shows at once.
export async function renderBody(
  env: Env,
  body: string,
  slug?: string,
): Promise<{ html: string; renderVersion: string }> {
  const { render } = await import("@drdustinedwards/site-helpers/render/nomath");
  try {
    const home = slug === "home";
    const { resolveImage, media } = await libraryImages(env, body, home ? "card" : "content");
    const out = await render({
      file: "page.md",
      body,
      resolveImage,
      options: { assertSafe: true, media, ...(home ? { priority: false } : {}) },
    });
    const html = String(out.html);
    return {
      // Prelum has no "eager but not first": without the priority every picture is lazy.
      html: home ? html.replaceAll(' loading="lazy"', ' loading="eager"') : html,
      renderVersion: out.renderVersion,
    };
  } catch (err) {
    throw new RefusedError(err instanceof Error ? err.message : "The page could not be rendered.");
  }
}

/**
 * Renders again each published page whose html or share image names a library file, after the file's bytes changed,
 * from the source its last publish put live: its html and share image then carry the new version and placeholder. The
 * working source and any waiting update are left alone, and nothing a writer did is recorded as a revision. A page
 * that no longer renders is logged and left as it is. Returns how many pages it rendered again.
 */
export async function rerenderUsing(env: Env, key: string): Promise<number> {
  const pages = getCarrelPages(env);
  // The key's address, as an original or a suffixed size (photo.jpg, photo.jpg.webp?w=640), never a longer key.
  const named = (text: string) => keysAtAddresses(text, MEDIA_ADDRESS).has(key);
  let done = 0;
  for (const page of await pages.list()) {
    if (!page.publishedAt || !named(`${page.html}\n${page.searchFields?.image?.url ?? ""}`))
      continue;
    try {
      const published = await pages.publishedSource(page.slug);
      if (published === null) throw new Error("no publish revision holds its live source");
      const { html, renderVersion } = await renderBody(env, parseSource(published).body, page.slug);
      const image = page.searchFields?.image;
      const [row] =
        image && keyOfAddress(image.url, MEDIA_ADDRESS) === key
          ? await getCarrelMedia(env).many([key])
          : [];
      // A shrink changes the size as well as the version, so the share image takes both.
      const searchFields =
        image && row
          ? {
              ...page.searchFields,
              image: { ...image, url: versionedPath(row), width: row.width, height: row.height },
            }
          : page.searchFields;
      if (await pages.rerendered(page.slug, page.html, { html, renderVersion, searchFields }))
        done += 1;
    } catch (err) {
      logEvent(
        "render.media-failed",
        { page: page.slug, key, error: err instanceof Error ? err.message : String(err) },
        { level: "error" },
      );
    }
  }
  return done;
}

/**
 * Renders again each published page whose stored html is older than Prelum's release (an upgrade left it behind), from
 * the source its last publish put live, so the page and prelum-content both read the current render. A page that no
 * longer renders is logged and left as it is. Returns how many pages it rendered again; with none stale it is one read.
 */
export async function rerenderStalePages(env: Env): Promise<number> {
  const { RENDER_VERSION } = await import("@drdustinedwards/site-helpers/render/nomath");
  const pages = getCarrelPages(env);
  let done = 0;
  for (const page of await pages.list()) {
    if (!page.publishedAt || page.renderVersion === RENDER_VERSION) continue;
    try {
      // A page Carrel never touched (no revision at all) is live as its row's source; one it did touch, as its last publish.
      const published =
        (await pages.publishedSource(page.slug)) ??
        ((await pages.revisions(page.slug)).length === 0 ? page.source : null);
      if (published === null) throw new Error("no publish revision holds its live source");
      const { html, renderVersion } = await renderBody(env, parseSource(published).body, page.slug);
      const fields = { html, renderVersion, searchFields: page.searchFields };
      if (await pages.rerendered(page.slug, page.html, fields)) done += 1;
    } catch (err) {
      logEvent(
        "render.stale-failed",
        { page: page.slug, error: err instanceof Error ? err.message : String(err) },
        { level: "error" },
      );
    }
  }
  return done;
}
