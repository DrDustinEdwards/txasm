// Shared plumbing for the TXASM Admin tools: the admin API call wrapped as people's data, the confirm step and the schemas. The result
// shapes, the confirm token, the tool types and the schemas are site-runtime's ./admin-mcp-kit.
import type { AuditEnv } from "@dustinedwards/site-runtime/audit-log";
import {
  adminConfirm,
  adminSchemas,
  confirmLine,
  STALE_CONFIRM,
  toolResults,
  type ToolOutput,
} from "@dustinedwards/site-runtime/admin-mcp-kit";
import { z } from "zod";

import { ApiLegError, callAdminTool, type ApiEnv } from "./api-client";

export type ToolEnv = Partial<ApiEnv> & Partial<AuditEnv> & { ADMIN_EMAIL?: string };

/** Text people wrote (names, schools, titles, meeting names) goes through site-runtime's outsideResult, inside <data> delimiters. */
const PEOPLE_DATA = "txasm-people-data";
const API = "the txasm admin API";

const results = toolResults();
const { said, inputError } = results;
const refusal = (result: Parameters<typeof results.refusal>[0]) =>
  results.refusal(result, "The txasm admin API");
const wrapperFailure = (cause: unknown) => results.wrapperFailure(cause, API);
const { confirmationFor, isConfirmed } = adminConfirm({
  label: "txasm-admin-mcp confirm v1",
  prefix: "txasm-mcp-confirm:",
});

export const { record, confirmSchema, confirmationFields } = adminSchemas(z);

async function guarded(body: () => Promise<ToolOutput>): Promise<ToolOutput> {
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
    const result = await callAdminTool(env, tool, args, signal);
    if (!result.ok) return refusal(result);
    const data = Array.isArray(result.data) ? { items: result.data } : result.data;
    return results.ok((data ?? {}) as Record<string, unknown>, PEOPLE_DATA);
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
    return inputError(STALE_CONFIRM);
  }
  return guarded(async () => {
    const preview = await callAdminTool(env, tool, { ...rest, dry_run: true }, signal);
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
      confirmLine(tool),
    );
  });
}
