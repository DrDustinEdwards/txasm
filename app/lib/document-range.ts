import { retryR2Read } from "@dustinedwards/site-runtime/r2-object";
import { isDatabaseDown } from "@dustinedwards/site-runtime/log";

// Byte ranges for a stored document, so a PDF viewer reads the pages it shows and not the whole file first. The Range
// header goes to R2's `range` option; the answer is 206 with Content-Range, 416 for a range past the end, and every
// answer says Accept-Ranges: bytes.
type Bucket = Pick<R2Bucket, "get" | "head">;

/** The object (the asked range of it when the request has a Range header), null when absent, or the 416. */
export async function readDocumentObject(
  bucket: Bucket,
  key: string,
  request: Request,
): Promise<R2ObjectBody | Response | null> {
  const ranged = request.headers.has("range");
  try {
    return await retryR2Read(() =>
      bucket.get(key, ranged ? { range: request.headers } : undefined),
    );
  } catch (error) {
    // R2 refuses a range it cannot satisfy; the answer says how long the object is.
    if (!ranged || isDatabaseDown(error)) throw error;
    const head = await bucket.head(key);
    if (!head) return null;
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${head.size}`, "Cache-Control": "no-store" },
    });
  }
}

/** The response made for `object`, as a 206 when the request asked for a range (R2 sets `range` on a whole read too); it gains Accept-Ranges either way. */
export function withRange(response: Response, object: R2ObjectBody, request: Request): Response {
  response.headers.set("Accept-Ranges", "bytes");
  const range = object.range as { offset?: number; length?: number; suffix?: number } | undefined;
  if (!range || !request.headers.has("range")) return response;
  const size = object.size;
  const start = range.suffix !== undefined ? Math.max(0, size - range.suffix) : (range.offset ?? 0);
  const length =
    range.suffix !== undefined ? Math.min(range.suffix, size) : (range.length ?? size - start);
  response.headers.set("Content-Range", `bytes ${start}-${start + length - 1}/${size}`);
  response.headers.set("Content-Length", String(length));
  return new Response(response.body, { status: 206, headers: response.headers });
}
