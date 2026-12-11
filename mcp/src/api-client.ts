/**
 * The API leg: one authenticated POST {tool, args} to /api/admin on the `txasm` Worker over the TXASM service binding (still
 * HTTP, so the site's middleware, bearer check and rate limit all run). The admin API owns every rule and acts as the site's
 * main admin (ADMIN_EMAIL's account, read on every call); nothing here interprets a rule. ADMIN_OPERATOR_TOKEN identifies
 * what this Worker may do; it is never the client's OAuth token (no token passthrough), and never the OPERATOR_TOKEN
 * Capsid holds.
 */

import { ApiLegError, callApi } from "@dustinedwards/site-runtime/mcp-server";

export interface ApiEnv {
  TXASM: Fetcher;
  /** The URL the bound Worker sees. A service binding ignores the host; the app reads its own URL. */
  SITE_ORIGIN: string;
  ADMIN_OPERATOR_TOKEN: string;
}

export interface ApiCallResult {
  status: number;
  ok: boolean;
  data?: unknown;
  /** On failure, the API's message VERBATIM. Never summarized or softened. */
  error?: string;
}

export { ApiLegError };

const LEG = {
  binding: "TXASM",
  token: "ADMIN_OPERATOR_TOKEN",
  api: "The txasm admin API",
  userAgent: "txasm-admin-mcp/0.1",
};

/** One tool of the admin API (app/lib/admin-api.server.ts in the site). Its JSON comes back as sent. */
export async function callAdmin(
  env: Partial<ApiEnv>,
  tool: string,
  args: Record<string, unknown> = {},
  signal?: AbortSignal,
): Promise<ApiCallResult> {
  const { status, ok, body } = await callApi(env, LEG, "/api/admin", {
    method: "POST",
    json: { tool, args },
    signal,
  });
  const answer = (body ?? {}) as { ok?: boolean; data?: unknown; error?: unknown };
  if (ok && answer.ok === true) return { status, ok: true, data: answer.data };
  return {
    status,
    ok: false,
    error:
      typeof answer.error === "string"
        ? answer.error
        : `The txasm admin API refused with status ${status}.`,
  };
}
