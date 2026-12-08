import { test } from "node:test";
import assert from "node:assert/strict";
import { Miniflare } from "miniflare";
import { readDocumentObject, withRange } from "../app/lib/document-range";

// Range requests for a stored document, against a Miniflare R2 bucket: 206 with Content-Range, a suffix range, 416 past
// the end, Accept-Ranges on a whole answer, and the bytes are the right ones.
test("a document answers byte ranges from R2", async () => {
  const mf = new Miniflare({
    modules: true,
    script: "export default { fetch() { return new Response('ok') } }",
    r2Buckets: ["FILES"],
  });
  try {
    const real = (await mf.getR2Bucket("FILES")) as unknown as R2Bucket;
    // Inside workerd, `range` takes the request's Headers; Miniflare's Node-side proxy cannot carry a Headers object, so
    // this reads the Range header into the R2Range workerd would, and the rest is Miniflare's R2.
    const bucket = {
      head: (key: string) => real.head(key),
      get: (key: string, options?: { range?: Headers }) => {
        const header = options?.range?.get("range");
        if (!header) return real.get(key);
        const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(header)!;
        return real.get(key, {
          range: from
            ? { offset: Number(from), length: to ? Number(to) - Number(from) + 1 : undefined }
            : { suffix: Number(to) },
        });
      },
    } as unknown as R2Bucket;
    const bytes = Uint8Array.from({ length: 1000 }, (_, i) => i % 251);
    await real.put("book.pdf", bytes, { httpMetadata: { contentType: "application/pdf" } });

    const serve = async (range?: string) => {
      const request = new Request("https://txasm.org/documents/book/inline", {
        headers: range ? { Range: range } : {},
      });
      const object = await readDocumentObject(bucket, "book.pdf", request);
      if (!object || object instanceof Response) return object;
      const whole = new Response(object.body, {
        headers: { "Content-Length": String(object.size), "Content-Type": "application/pdf" },
      });
      return withRange(whole, object, request);
    };

    const whole = (await serve()) as Response;
    assert.equal(whole.status, 200);
    assert.equal(whole.headers.get("Accept-Ranges"), "bytes");
    assert.equal(whole.headers.get("Content-Length"), "1000");
    assert.equal((await whole.arrayBuffer()).byteLength, 1000);

    const part = (await serve("bytes=0-99")) as Response;
    assert.equal(part.status, 206);
    assert.equal(part.headers.get("Content-Range"), "bytes 0-99/1000");
    assert.equal(part.headers.get("Content-Length"), "100");
    assert.equal(part.headers.get("Accept-Ranges"), "bytes");
    assert.deepEqual(new Uint8Array(await part.arrayBuffer()), bytes.slice(0, 100));

    const open = (await serve("bytes=900-")) as Response;
    assert.equal(open.status, 206);
    assert.equal(open.headers.get("Content-Range"), "bytes 900-999/1000");
    assert.deepEqual(new Uint8Array(await open.arrayBuffer()), bytes.slice(900));

    const tail = (await serve("bytes=-50")) as Response;
    assert.equal(tail.status, 206);
    assert.equal(tail.headers.get("Content-Range"), "bytes 950-999/1000");
    assert.deepEqual(new Uint8Array(await tail.arrayBuffer()), bytes.slice(950));

    const clipped = (await serve("bytes=990-5000")) as Response;
    assert.equal(clipped.headers.get("Content-Range"), "bytes 990-999/1000");

    const past = (await serve("bytes=5000-6000")) as Response;
    assert.equal(past.status, 416);
    assert.equal(past.headers.get("Content-Range"), "bytes */1000");

    assert.equal(
      await readDocumentObject(
        bucket,
        "missing.pdf",
        new Request("https://x/", { headers: { Range: "bytes=0-1" } }),
      ),
      null,
    );
  } finally {
    await mf.dispose();
  }
});
