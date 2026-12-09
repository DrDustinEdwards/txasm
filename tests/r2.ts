// A Miniflare R2 bucket as code running inside workerd sees it. Miniflare's Node-side proxy cannot carry a Headers
// object either way, so `range: request.headers` and `object.writeHttpMetadata(headers)` (both fine in workerd, and
// what site-runtime's r2ObjectResponse uses) are done here on the Node side; everything else is Miniflare's R2.
type Stored = { httpMetadata?: R2HTTPMetadata };

function inWorkerd<T extends Stored>(object: T | null): T | null {
  if (!object) return null;
  return new Proxy(object, {
    get(target, key) {
      if (key === "writeHttpMetadata") {
        return (headers: Headers) => {
          const meta = target.httpMetadata ?? {};
          if (meta.contentType) headers.set("content-type", meta.contentType);
          if (meta.contentDisposition) headers.set("content-disposition", meta.contentDisposition);
          if (meta.cacheControl) headers.set("cache-control", meta.cacheControl);
        };
      }
      const value = Reflect.get(target, key) as unknown;
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

function r2Range(header: string): R2Range {
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(header) ?? [];
  if (!from) return { suffix: Number(to) };
  return to
    ? { offset: Number(from), length: Number(to) - Number(from) + 1 }
    : { offset: Number(from) };
}

export function workerdBucket(real: R2Bucket): R2Bucket {
  return new Proxy(real, {
    get(target, key) {
      if (key === "head") return async (name: string) => inWorkerd(await target.head(name));
      if (key === "get") {
        return async (name: string, options?: { range?: Headers | R2Range }) => {
          const header = options?.range instanceof Headers ? options.range.get("range") : null;
          const range = header ? r2Range(header) : (options?.range as R2Range | undefined);
          return inWorkerd(await target.get(name, range ? { range } : undefined));
        };
      }
      const value = Reflect.get(target, key) as unknown;
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
