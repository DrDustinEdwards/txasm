import type { MiniflareOptions } from "miniflare";

/** A Miniflare worker that only holds the given D1 databases and R2 buckets, for tests that need storage and no code. */
export function storageOnly(d1: string[], r2: string[] = []): MiniflareOptions {
  const bindings = {
    ...Object.fromEntries(d1.map((name) => [name, { type: "d1" as const }])),
    ...Object.fromEntries(r2.map((name) => [name, { type: "r2" as const }])),
  };
  return {
    workers: [
      {
        config: {
          name: "storage",
          compatibilityDate: "2026-12-22",
          manifest: {
            mainModule: "index.js",
            modules: {
              "index.js": {
                type: "esm",
                contents: "export default { fetch() { return new Response('ok') } }",
              },
            },
          },
          env: bindings,
        },
      },
    ],
  };
}
