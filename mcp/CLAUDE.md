# CLAUDE.md - mcp/ (TXASM Admin)

The repo's CLAUDE.md governs this folder too.

## What this is

TXASM Admin: the admin MCP server for txasm.org (https://admin-mcp.txasm.org/mcp, on since 2026-12-11), its own Cloudflare Worker `txasm-admin-mcp`, a wrapper over the
site's `/api/admin` (`app/lib/admin-api.server.ts`), which acts as the main admin and owns every rule. Own package.json
and npm lockfile (no workspace dependency). Built from Foxing Admin's (foxing `mcp/`).

## Security floor

Each guard has a test marked PLANT; a guard is trusted only after its plant was seen red. The door (`src/index.ts`) is
site-runtime's `adminMcpWorker`, and its guards' PLANT tests live there (`test/admin-mcp.test.mjs`).

## Commands (in mcp/)

- `npm ci`, `cp wrangler.jsonc.example wrangler.jsonc`, then `npm run typecheck`, `npm test`, `npm run build` (dry run)
- `npm run check:conformance`: the official MCP suite against `.conformance.json`'s baseline (CI's `conformance` job)
- A merge to main deploys it (`deploy` in .github/workflows/ci-mcp.yml, devkit's worker-deploy.yml, on while the
  repository variable MCP_DEPLOY is `true`). Never deploy from a session.
