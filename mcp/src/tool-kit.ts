// Shared plumbing for the TXASM Admin tools: result shapes, the admin API call, the confirm step and common input schemas.
import type { AuditEnv } from "@dustinedwards/site-runtime/audit-log";
import { errorMessage, logEvent } from "@dustinedwards/site-runtime/log";
import { outsideResult } from "@dustinedwards/site-runtime/mcp-server";
import { z } from "zod";

import { ApiLegError, callAdmin, type ApiCallResult, type ApiEnv } from "./api-client";
import { confirmationFor, isConfirmed } from "./confirm";

export type ToolEnv = Partial<ApiEnv> & Partial<AuditEnv> & { ADMIN_EMAIL?: string };

export type ToolOutput = {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
};

/** Text people wrote (names, schools, titles, meeting names) goes through site-runtime's outsideResult, inside <data> delimiters. */
export const PEOPLE_DATA = "txasm-people-data";

export function ok(
  data: Record<string, unknown>,
  outside: string | null = PEOPLE_DATA,
): ToolOutput {
  if (outside) return outsideResult(outside, data);
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

function said(data: Record<string, unknown>, line: string): ToolOutput {
  return {
    content: [{ type: "text", text: `${line}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

export function inputError(message: string): ToolOutput {
  return { isError: true, content: [{ type: "text", text: message }] };
}

export function refusal(result: ApiCallResult): ToolOutput {
  return {
    isError: true,
    content: [{ type: "text", text: result.error ?? "The txasm admin API refused the request." }],
    structuredContent: { status: result.status, error: result.error ?? null },
  };
}

/** A failure on this side: the client gets only its kind (raw text can carry hosts or config names); the detail goes to the log. */
export function wrapperFailure(cause: unknown): ToolOutput {
  const kind = cause instanceof ApiLegError ? cause.kind : "unexpected";
  logEvent("tool_failure", { kind, error: errorMessage(cause) }, { level: "error" });
  const message =
    cause instanceof ApiLegError
      ? `The MCP server could not complete its request to the txasm admin API (${kind}). Nothing more is shown here; the detail is in the server's log.`
      : "The MCP server failed unexpectedly. Nothing more is shown here; the detail is in the server's log.";
  return { isError: true, content: [{ type: "text", text: message }] };
}

export async function guarded(body: () => Promise<ToolOutput>): Promise<ToolOutput> {
  try {
    return await body();
  } catch (cause) {
    return wrapperFailure(cause);
  }
}

/** One admin API tool, its answer wrapped as people's data (an array goes under `items`). */
export function apiTool(
  env: ToolEnv,
  tool: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<ToolOutput> {
  return guarded(async () => {
    const result = await callAdmin(env, tool, args, signal);
    if (!result.ok) return refusal(result);
    const data = Array.isArray(result.data) ? { items: result.data } : result.data;
    return ok((data ?? {}) as Record<string, unknown>);
  });
}

/**
 * A tool that changes txasm.org. Without `confirm` nothing changes: the API is asked with dry_run, and its answer comes
 * back as the preview with a token for exactly these arguments. The same call with that token, within ten minutes, runs
 * once.
 */
export async function confirmedApiTool(
  env: ToolEnv,
  tool: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<ToolOutput> {
  const { confirm, ...rest } = args;
  if (typeof confirm === "string") {
    if (await isConfirmed(env, tool, args, confirm)) {
      return apiTool(env, tool, { ...rest, dry_run: false }, signal);
    }
    return inputError(
      "This confirm token was not issued for exactly these arguments, or it has expired. Nothing was changed. " +
        "Call again without confirm for a fresh preview.",
    );
  }
  return guarded(async () => {
    const preview = await callAdmin(env, tool, { ...rest, dry_run: true }, signal);
    if (!preview.ok) return refusal(preview);
    const issued = await confirmationFor(env, tool, args);
    if (!issued) throw new ApiLegError("ADMIN_OPERATOR_TOKEN is unset", "unconfigured");
    return said(
      {
        confirmation_required: true,
        confirm: issued.token,
        expires_at: issued.expiresAt,
        preview: (preview.data ?? {}) as Record<string, unknown>,
      },
      "Nothing was changed. Show the administrator this preview and ask them to approve it. Only on their yes, call " +
        `${tool} again with exactly the same arguments plus confirm. The token is good for ten minutes and only for ` +
        "these arguments.",
    );
  });
}

export type Annotations = {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
};

export type Level = "read" | "write";

export interface ToolDefinition {
  name: string;
  /** The scope a call needs, fixed per tool and never inferred from an annotation. */
  scope: Level;
  config: {
    title: string;
    description: string;
    inputSchema: z.ZodObject<z.ZodRawShape>;
    outputSchema: z.ZodObject<z.ZodRawShape>;
    annotations: Annotations;
  };
  handler: (
    env: ToolEnv,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ) => Promise<ToolOutput>;
}

export const READ_ONLY: Annotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

export const record = z.record(z.string(), z.unknown());

export const confirmSchema = z
  .string()
  .regex(
    /^[A-Za-z0-9_-]{1,2048}\.[A-Za-z0-9_-]{43}$/,
    "Pass the confirm token from the preview, unchanged.",
  )
  .optional()
  .describe(
    "Leave out on the first call: it changes nothing and returns a preview and a confirm token. After the " +
      "administrator approves the preview, call again with the same arguments and this token.",
  );

export const confirmationFields = {
  confirmation_required: z.literal(true).optional(),
  confirm: z.string().optional(),
  expires_at: z.string().optional(),
  preview: record.optional(),
};
