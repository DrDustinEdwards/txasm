/**
 * The no-second-path guarantees, read from the files themselves:
 * - the Worker's bindings are exactly the allowlist (no D1, R2, Stripe or any
 *   binding that reaches txasm's data; TXASM is the only service binding),
 * - nothing in src/ imports txasm's app, so the admin API is the
 *   only way in.
 *
 * The door (audience, administrator, scope list, rate limit) is site-runtime's adminMcpWorker, tested there.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, test } from "node:test";

const config = JSON.parse(
  readFileSync(new URL("../wrangler.jsonc.example", import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, ""),
);

describe("bindings", () => {
  test("are exactly the allowlist", () => {
    const keys = Object.keys(config).filter((k) =>
      [
        "d1_databases",
        "r2_buckets",
        "kv_namespaces",
        "services",
        "durable_objects",
        "queues",
        "ai",
        "vectorize",
        "hyperdrive",
        "analytics_engine_datasets",
        "secrets_store_secrets",
      ].includes(k),
    );
    assert.deepEqual(keys.sort(), ["durable_objects", "kv_namespaces", "r2_buckets", "services"]);
    assert.deepEqual(config.services, [{ binding: "TXASM", service: "txasm" }]);
    // The one bucket is this server's own copy of its tool-call log (L6), never one of txasm's.
    assert.deepEqual(config.r2_buckets, [
      { binding: "AUDIT_BUCKET", bucket_name: "txasm-admin-mcp-tool-calls" },
    ]);
    assert.deepEqual(
      config.kv_namespaces.map((k: { binding: string }) => k.binding),
      ["OAUTH_KV"],
    );
    assert.deepEqual(config.durable_objects.bindings.map((b: { name: string }) => b.name).sort(), [
      "MCP_RATE_LIMIT",
      "TOOL_CALL_LOG",
    ]);
  });

  test("no var or secret name mentions PayPal or the database", () => {
    const text = readFileSync(new URL("../wrangler.jsonc.example", import.meta.url), "utf8");
    assert.doesNotMatch(Object.keys(config.vars).join(" "), /PAYPAL|D1|DB\b/i);
    assert.doesNotMatch(text.replace(/\/\/.*$/gm, ""), /PAYPAL|database_id/i);
  });
});

describe("imports", () => {
  test("src/ reaches nothing outside mcp/: no ../ path into the site's app", () => {
    const dir = new URL("../src/", import.meta.url);
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));
    assert.ok(files.length >= 7, `read ${files.length} source files`);
    let read = 0;
    for (const file of files) {
      const source = readFileSync(new URL(file, dir), "utf8");
      // from "x", a bare import "x", and a dynamic import("x").
      const specifiers = [
        ...source.matchAll(/(?:\bfrom\s+|\bimport\s*\(?\s*)["']([^"']+)["']/g),
      ].map((m) => m[1]);
      read += specifiers.length;
      for (const spec of specifiers) {
        assert.ok(!spec.startsWith("../"), `${file} imports ${spec}`);
      }
    }
    // Pair the check with what it read, so "no violations" cannot mean "nothing read".
    assert.ok(read >= 20, `read only ${read} import specifiers`);
  });
});
