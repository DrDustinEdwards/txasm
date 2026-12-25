# TXASM Admin (the admin MCP server)

TXASM Admin lets the site's main admin run txasm.org from Claude: what waits on the admin, the meetings, people and
names to review, the membership list, and emailing presenters their times. It is two parts:

- **The admin API**, `/api/admin` on the site (`app/lib/admin-api.server.ts`): site-runtime's operator door with its own
  bearer, `ADMIN_OPERATOR_TOKEN`. Every tool acts as the account of `ADMIN_EMAIL`, read on every call, so the data
  layer's checks run as they do on the admin pages. A tool that changes something takes `dry_run`. Closed (503) until
  the secret is set. Capsid's `OPERATOR_TOKEN` does not open it.
- **The MCP server**, the `txasm-admin-mcp` Worker in `mcp/` at https://admin-mcp.txasm.org/mcp: site-runtime's
  `adminMcpWorker` door (Cloudflare Access sign-in for `ADMIN_EMAIL` only, OAuth, rate limit, the tool-call log) and
  the tools below. Its only route to the site is the `TXASM` service binding. A write tool previews first and runs only
  when called again with the preview's confirm token.

| Tool                          | Scope | What it does                                                                                                |
| ----------------------------- | ----- | ----------------------------------------------------------------------------------------------------------- |
| `txasm_whats_next`            | read  | Each open meeting's balances, refunds, reviews and decisions; messages; unlinked names; the membership list |
| `txasm_list_meetings`         | read  | Every meeting: slug, stage, dates, place                                                                    |
| `txasm_read_meeting`          | read  | One meeting's dates, deadlines, windows and counts                                                          |
| `txasm_find_people`           | read  | People by name, with id and school                                                                          |
| `txasm_names_to_review`       | read  | What Names to Review lists                                                                                  |
| `txasm_load_member_list`      | write | Load Membership List                                                                                        |
| `txasm_same_person`           | write | Same Person on Names to Review                                                                              |
| `txasm_add_school`            | write | Other Schools on a person's page                                                                            |
| `txasm_set_officer_school`    | write | The school on an old officer line that printed none                                                         |
| `txasm_merge_people`          | write | Merge on a person's page                                                                                    |
| `txasm_refresh_cache`         | write | Drops the stored public pages after a change made by hand to the database                                   |
| `txasm_email_presenter_times` | write | Email Presenters Their Times                                                                                |

## Turning it on

The Worker does not deploy until the repository variable `MCP_DEPLOY` is `true`
(`.github/workflows/ci-mcp.yml`). Before that, once:

1. Make one random value of at least 32 characters and set it as `ADMIN_OPERATOR_TOKEN` on both Workers (`txasm` and
   `txasm-admin-mcp`).
2. Create the KV namespace `txasm-admin-mcp-oauth` and the R2 bucket `txasm-admin-mcp-tool-calls` (with a
   one-year lock rule and a 366-day expiry rule on `tool-calls/`).
3. In Cloudflare Zero Trust, add an Access for SaaS (OIDC) application with the redirect URL
   `https://admin-mcp.txasm.org/callback`, and set its client id and secret on `txasm-admin-mcp` as
   `ACCESS_SAAS_CLIENT_ID` and `ACCESS_SAAS_CLIENT_SECRET`; set `ADMIN_EMAIL` there too.
4. Set `MCP_DEPLOY` to `true`. The next merge deploys it, checks `/health` and the live door, and rolls back on a refusal.
5. Add `https://admin-mcp.txasm.org/mcp` as a connector in Claude.
