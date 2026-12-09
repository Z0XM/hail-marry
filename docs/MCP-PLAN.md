# Future: Hail Marry as an MCP server

**Status:** idea, not built. Written 2026-12-09 for a later decision.

## Goal

Expose the trip's tools over MCP. Then you (and anyone in the crew with their own account) can plan from Claude, Claude Code, Gemini or Gemini CLI. That usage counts against each person's own subscription, not the app's API credits.

## Where it would work

| Client | How | Notes |
|---|---|---|
| Claude (web, Desktop, **Android/iOS**) | Add a custom connector (server URL) on claude.ai or Desktop. It then appears in the mobile apps. | Every plan; Free allows only one custom connector. Claude connects from Anthropic's cloud, so the server must be public (trip.z0xm.com is). Adding from the phone itself is beta/limited. |
| Gemini app (web, **Android**) | Add a "custom app" by MCP server URL in the Gemini web app; use it on mobile, invoke with `@`. | Rolled out mid-2026. English only, needs "Keep Activity" on. Confirm it's in your account first. |
| Claude Code, Gemini CLI | MCP config with the URL plus a token header. | Easiest to support. |

## What it would not replace

- **In-app co-pilot stays.** It's the only way friends without their own AI accounts can use AI. It's also the only place with map markers, Apply/Dismiss previews and selection-aware answers. Haiku 5.5 costs only a few dollars per trip.
- **Subscription terms.** A personal Claude subscription must not power the app's backend for others. MCP only helps when each person connects with their own account.
- **Background jobs still use the API.** Bulk place notes (Batches) and booking extraction from uploaded PDFs run on the server and keep using API credits.

## Design sketch

- **Endpoint:** `https://trip.z0xm.com/api/mcp`, MCP Streamable HTTP transport (not the older SSE), official MCP TypeScript SDK.
- **Tools:** reuse `src/lib/ai/tools.ts` as-is: get_trip, add_stop, update_stop, suggest_places, search_along_route, search_nearby, get_weather, eta_at_point, get_friend_locations, plan_fuel. Add a `get_place_notes` resource/tool.
  - `add_stop` keeps creating unrouted "AI suggestions" that the crew accepts in the app.
  - `update_stop` would also become a stored suggestion the crew approves, since there's no in-app Apply card over MCP.
  - Every edit is recorded with the user and `viaAi`, so undo and the Log tab still work.
- **Auth (the biggest piece of work):**
  - Phone apps need **OAuth 2.1** (authorization code + PKCE, dynamic client registration, `/.well-known/oauth-authorization-server` and protected-resource metadata).
  - The login page reuses the existing Hail Marry username/password, so each friend gets only their own access.
  - CLI clients can use a simpler per-user token (generated in the user menu, revocable).
- **Safety:** crew-only (no public access), rate limits per user, no tool returns booking confirmation numbers or phone numbers unless the user is crew, and the log of MCP calls is visible in Admin.

## Rough effort

1. MCP endpoint + tool wrapping with token auth (for CLIs): small.
2. OAuth server for Claude/Gemini apps: medium.
3. Admin view of MCP clients/tokens and revocation: small.

## Sources checked

- Claude connectors FAQ: https://claude.com/docs/connectors/faq
- Claude Help Center, connectors: https://support.claude.com/en/articles/11176164-connectors-in-claude
- Gemini Help, custom apps: https://support.google.com/gemini/answer/17209137
- TechRepublic, Gemini Spark app connections: https://www.techrepublic.com/article/news-gemini-spark-app-integrations/
