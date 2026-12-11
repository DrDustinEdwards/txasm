/**
 * TXASM Admin: the admin MCP server for txasm.org. Its own Worker: no D1, no R2 of the site's, no PayPal key. Its only
 * route to the site is the TXASM service binding to /api/admin, which owns every rule and acts as the site's main admin
 * (ADMIN_EMAIL's account) on every call. It is site-runtime's adminMcpWorker, the shared door (Origin/Host checks, OAuth,
 * Cloudflare Access sign-in for the single ADMIN_EMAIL, rate limit, /owner, /health); txasm's own parts are its name,
 * consent text, binding and MCP server (mcp-handler.ts).
 */

import OAuthProvider from "@cloudflare/workers-oauth-provider";
import { privateRobotsResponse } from "@drdustinedwards/site-helpers/robots";
import { adminMcpWorker, type AdminMcpEnv } from "@dustinedwards/site-runtime/admin-mcp";
import { foxingMcp } from "@dustinedwards/site-runtime/sites";

import type { ApiEnv } from "./api-client";
import { handleMcp, SERVER } from "./mcp-handler";

export { RateLimiter as McpRateLimit } from "@dustinedwards/site-runtime/rate-limit/durable-object";
export { ToolCallLog } from "@dustinedwards/site-runtime/audit-log";

export interface Env extends AdminMcpEnv, Partial<ApiEnv> {}

// The door's registry entry. site-runtime's ./sites has no txasm-mcp entry yet; until a release adds one, it is the
// standard admin door's (Foxing Admin's options, which every admin MCP server shares) at this server's own origin.
const txasmMcp = { ...foxingMcp, id: "txasm-mcp", origin: "https://admin-mcp.txasm.org" };

export default adminMcpWorker<Env>({
  name: "TXASM Admin",
  server: SERVER,
  site: txasmMcp,
  securityTxt: { contact: "security@dustinedwards.info", expires: "2027-09-28T00:00:00.000Z" },
  about: `<p>TXASM Admin runs txasm.org for its administrator: what waits on you, the meetings,
the people and names to review, the membership list, and presenter times.</p>
<p>It will always be able to read. Changes (loading the membership list, saying two names are one
person, emailing presenters) need the box below, and each shows you a preview first.</p>`,
  // The service binding is checked by presence only: a request over it would be an admin API call.
  api: { binding: "TXASM", name: "txasm" },
  OAuthProvider,
  serve: (request, env, ctx, caller) => handleMcp(request, env, ctx, caller),
  // The door is for machines: its robots.txt is Prelum's private-host response, Disallow: / for every crawler.
  routes: (request) =>
    new URL(request.url).pathname === "/robots.txt" ? privateRobotsResponse() : null,
});
