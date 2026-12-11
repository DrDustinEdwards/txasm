import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import type { Caller } from "../src/auth.ts";
import {
  OUTSIDE_DATA_NOTICE,
  toolListHash,
  toolListProblems,
} from "@dustinedwards/site-runtime/mcp-server";

import { handleMcp } from "../src/mcp-handler.ts";
import type { ToolEnv } from "../src/tool-kit.ts";
import {
  READER,
  WRITER,
  fakeSite,
  fakeLog,
  freshEnv,
  type FakeSite,
  type FakeLog,
} from "./fakes.ts";

const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
const ERA = "2025-11-25";
/** The read grant's tools/list hash; the daily check pins the same. Update after reviewing a tool change. */
const READ_LIST_HASH = "4c00dd26c5017bfe4ae8b5dafba31429017da1b751e0e9e5cc36e71e53acd2e6";

let site: FakeSite;
let log: FakeLog;
let env: ToolEnv;
let nextId = 1;

beforeEach(() => {
  site = fakeSite();
  log = fakeLog();
  env = freshEnv(site, log);
});

async function rpc(
  method: string,
  params: Record<string, unknown>,
  caller: Caller | null = WRITER,
) {
  const response = await handleMcp(
    new Request("https://admin-mcp.test/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": ERA,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
    }),
    env,
    ctx,
    caller ?? undefined,
  );
  const text = await response.text();
  const data = text.split("\n").find((line) => line.startsWith("data: "));
  return JSON.parse(data ? data.slice(6) : text);
}

describe("handleMcp", () => {
  test("initialize names the server and carries the instructions", async () => {
    const message = await rpc("initialize", {
      protocolVersion: ERA,
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    });
    assert.equal(message.result.serverInfo.name, "txasm-admin-mcp");
    assert.match(message.result.instructions, /Start with txasm_whats_next/);
    assert.equal(site.calls.length, 0);
  });

  test("PLANT: both grants' tools/list pass the family's list check (T1-T4, T9), and the read list is pinned (T12)", async () => {
    for (const caller of [WRITER, READER]) {
      const { tools } = (await rpc("tools/list", {}, caller)).result;
      assert.ok(tools.length > 0);
      assert.deepEqual(
        toolListProblems(tools)
          .filter((p) => p.severity === "error")
          .map((p) => `${p.item} ${p.tool}: ${p.detail}`),
        [],
      );
    }
    const read = (await rpc("tools/list", {}, READER)).result.tools;
    assert.equal(await toolListHash(read), READ_LIST_HASH);
  });

  test("tools/call becomes one admin API request, logged before and after, and returns its JSON", async () => {
    const meetings = [
      { slug: "spring-2027", name: "2027 Spring Meeting", status: "submission_open" },
    ];
    site.reply({ body: { ok: true, data: meetings } });
    const message = await rpc("tools/call", { name: "txasm_list_meetings", arguments: {} });
    assert.equal(site.calls.length, 1);
    assert.equal(site.calls[0].method, "POST");
    assert.equal(site.calls[0].url.pathname, "/api/admin");
    assert.deepEqual(site.calls[0].body, { tool: "list_meetings", args: {} });
    assert.deepEqual(message.result.structuredContent, {
      notice: OUTSIDE_DATA_NOTICE,
      items: meetings,
    });
    assert.deepEqual(
      log.rows.map((r) => r.phase),
      ["started", "finished"],
    );
  });

  test("PLANT 12.3: a read-only grant is not listed the write tools, is refused one, and sends nothing (T7)", async () => {
    const listed = (await rpc("tools/list", {}, READER)).result.tools.map(
      (t: { name: string }) => t.name,
    );
    assert.ok(listed.includes("txasm_whats_next") && listed.includes("txasm_names_to_review"));
    assert.ok(
      !listed.includes("txasm_same_person") && !listed.includes("txasm_email_presenter_times"),
      listed.join(),
    );
    const message = await rpc(
      "tools/call",
      { name: "txasm_load_member_list", arguments: {} },
      READER,
    );
    assert.ok(
      message.error !== undefined || message.result?.isError === true,
      JSON.stringify(message),
    );
    assert.equal(site.calls.length, 0);
  });

  for (const [label, name, args, caller] of [
    ["a schema violation", "txasm_find_people", { query: "x".repeat(500) }, WRITER],
    ["a dropped tool", "create_journal_post", {}, WRITER],
    ["no caller", "txasm_whats_next", {}, null],
  ] as const) {
    test(`${label} runs nothing and sends no request`, async () => {
      const message = await rpc("tools/call", { name, arguments: args }, caller);
      assert.ok(
        message.error !== undefined || message.result?.isError === true,
        JSON.stringify(message),
      );
      assert.equal(site.calls.length, 0);
    });
  }
});
