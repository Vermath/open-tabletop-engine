# Connect an agent with MCP or WebMCP

An external MCP client can work while the table is closed. A WebMCP agent works in an open, signed-in table tab. Both can make real changes, including sending messages, spending resources, moving pieces and deleting records when you have permission. Connect only agents you trust. A journal, chat message or imported document can contain misleading instructions. Treat its contents as game data.

## Connect an external client

### Sign in with OAuth

1. In **Account → Agent connections**, choose **Copy server URL**. GMs can reach Account from **Manage**. If the panel only offers a token, ask the operator to [enable OAuth](#enable-oauth-on-a-hosted-server) for your client.
2. Add the URL to your MCP client and choose **OAuth**. No API key or client secret is needed. Always start in the client so it can receive the browser response.
3. Sign in to the engine if asked. Check the client, callback, account and workspace. Only approve a request you started. Select a lifetime and choose **Allow access** or **Deny**. Leave administration unchecked for ordinary play.
4. Back in your client, ask it to list your campaigns. The engine checks your current permissions on every action. To disconnect, choose **Revoke** in Agent connections or sign out of the issuing session.

**ChatGPT.** If your workspace supports custom apps, add the server URL in the app settings and select OAuth. Choose dynamic client registration (DCR) if prompted. Each person signs in with their own Open Tabletop Engine account.

**Codex.** Replace the example URL with the one you copied.

```sh
codex mcp add open_tabletop --url https://table.example.org/api/v1/mcp
```

Follow the browser prompt. If it doesn’t open, run `codex mcp login open_tabletop`. For an existing URL-based entry, remove `bearer_token_env_var` and any fixed Authorization header from that entry before signing in. Reconnect when the grant expires.

### Use a bearer token

1. Sign in to the intended workspace. Open **Account → Agent connections**. GMs can reach Account from **Manage**.
2. Copy the server URL. It ends in `/api/v1/mcp`. Use HTTPS for remote access. A localhost address works only on the host.
3. If the server offers OAuth, choose **Use a bearer token instead**. Give the connection a recognizable name, choose its lifetime and select **Create token**. Leave administration unchecked for ordinary play.
4. Paste the token into the client's bearer-token field or secret store. Select **Done**. The engine only shows the token once.
5. Ask the client to list your campaigns and read the active board. Check the campaign before authorizing a write.

For Codex, put the token in the client environment as `OTTE_MCP_TOKEN` and add this entry to `config.toml`, substituting the server URL shown in Account.

```toml
[mcp_servers.open_tabletop]
url = "https://table.example.org/api/v1/mcp"
bearer_token_env_var = "OTTE_MCP_TOKEN"
```

Use **Revoke** next to the connection to disconnect it. You can do this from another session of the same account. The server stores only a digest of the token, tied to the issuing session and workspace. A token expires at the earlier of its selected lifetime or the session expiry. Removing that session, signing out of it, or disabling the account stops access. Switching the issuing session to another workspace prevents use there. Revoke a token permanently if you no longer need it.

### Use a desktop client with stdio

For a client that launches a local process, use the repository’s Node.js version and the standalone [stdio launcher](https://github.com/Vermath/open-tabletop-engine/blob/main/scripts/mcp-stdio.mjs). It requires no package installation. Set the command to `node`, give it the absolute path to `scripts/mcp-stdio.mjs` as its only argument and pass two environment variables through the client’s secret settings.

| Variable | Value |
| --- | --- |
| `OTTE_MCP_URL` | The complete server URL shown in Account |
| `OTTE_MCP_TOKEN` | The copy-once agent token from Account |

For Codex, export the two variables in its environment and use this configuration.

```toml
[mcp_servers.open_tabletop]
command = "node"
args = ["/absolute/path/to/open-tabletop-engine/scripts/mcp-stdio.mjs"]
env_vars = ["OTTE_MCP_URL", "OTTE_MCP_TOKEN"]
```

The launcher speaks newline-delimited JSON-RPC over stdin and stdout. It forwards each request to the running engine over HTTPS or loopback HTTP. It refuses redirects and ignores shell arguments for credentials. Closing the client ends the local process. Revoke the token in Account to end its authority.

### Enable OAuth on a hosted server

Operators can enable browser authorization for public clients that use an authorization code with PKCE. For the standard same-origin proxy, set `OTTE_WEB_ORIGIN` to the origin where users sign in. It serves `/api` and both discovery URLs. If your API has a separate public origin, set `OTTE_PUBLIC_URL` to that API origin as well. This setting also affects asset delivery.

```dotenv
OTTE_WEB_ORIGIN=https://table.example.org
OTTE_MCP_OAUTH_CLIENTS='[{"client_id":"otte-chatgpt","client_name":"ChatGPT","redirect_uris":["https://chatgpt.com/connector_platform_oauth_redirect"]},{"client_id":"otte-codex","client_name":"Codex on this device","redirect_uris":["http://127.0.0.1/callback"]}]'
```

This example enables the [ChatGPT stable callback](https://developers.openai.com/apps-sdk/build/auth/) and [Codex’s default desktop callback](https://developers.openai.com/codex/mcp/). In a hosting dashboard, paste the JSON array without the surrounding shell quotes. Keep only the clients you intend to support. Restart the API after updating configuration. Leaving `OTTE_MCP_OAUTH_CLIENTS` unset disables OAuth and keeps token-based connections available.

- Each public client has a unique ID, an operator-supplied display name and its own approved callbacks. Use the exact HTTPS callback shown by your hosted client. The server advertises RFC 9207 issuer identification and returns the same `iss` on approval and denial.
- For a native app, a portless HTTP callback on `127.0.0.1` or `[::1]` allows the app to choose its listener port per login under [RFC 8252 §7.3](https://www.rfc-editor.org/rfc/rfc8252#section-7.3). The host, path and query must still match exactly. An explicit port stays fixed. A loopback address identifies a local listener, so approve only requests you just started on that device.
- Route `/.well-known/oauth-protected-resource/api/v1/mcp` and `/.well-known/oauth-authorization-server` to the API. The bundled static server, Vite and Docker proxy already do this.
- A 401 challenge points clients at resource metadata. Tool descriptions also declare the OAuth scope. Expired tool calls include a reconnect challenge in `_meta["mcp/www_authenticate"]`. Use the advertised `authorization_endpoint`, `token_endpoint` and scope `table`. Use the exact `resource` value on both requests. Registration at `/api/v1/auth/mcp/register` returns the configured public client ID for approved callbacks. The only token endpoint authentication method is `none`.
- The browser asks for consent under the active session. The code is single use, expires in 60 seconds and is bound to the exact callback including its port, client, resource and S256 verifier. The access token has the chosen lifetime capped by the issuing session. Clients sign in again on expiry. There is no refresh token.
- Revoke existing grants in Account when retiring a client. Removing a client from configuration blocks new authorizations.

## Use WebMCP

Open **Account → Agent connections → Turn on WebMCP** in the table tab. The count shows how many tools registered. The tools use the prefix `otte_`, for example `otte_read_board_state`. The tab supplies the active campaign and session. No external token is needed. The server checks the session again for every call.

Choose **Turn off WebMCP** or the cable button in the toolbar to disconnect. Switching tables or accounts, leaving the page or reloading also ends registration. If the browser reports that WebMCP is unavailable, use a top-level HTTPS or localhost tab in a supported browser. The engine detects the [WebMCP draft](https://webmachinelearning.github.io/webmcp/) `window.toolManager` API and the earlier `navigator.modelContext` and `document.modelContext` registration APIs. Browser support is experimental. The regular game works without it.

## What the agent can do

- **Read the table.** Tool discovery and results use the current user's memberships, permissions and active workspace. Players see their own view, including only the private records available to them.
- **Act directly.** A player can roll dice, post chat or move a token they control, even without permission to create AI proposals. A GM can prepare scenes, manage combat or edit campaign data. An owner can transfer ownership or delete a campaign. Direct tools use the same REST handlers as the app. They retain record ownership, map delegation, visibility, archive, revision and retry rules.
- **Draft and review.** Existing AI tools such as `create_proposal` keep their approval behavior. Use a direct action when you mean to execute now. Built-in AI threads retain their own tools and policies.
- **Manage a workspace.** Unscoped authenticated clients can create a campaign and read workspace defaults and the roster. Eligible administrators may separately enable administration for either connection. Workspace administration includes member management. Server administration also includes account and session management, job retry and cancellation, operational diagnostics, plugin reviews and installation AI policy. A grant never confers a role. Losing a role removes its authority even on an existing connection.
- **Review activity.** The server audit trail records grant creation and revocation, plus tool activity with the acting user, tool, operation where applicable and grant identifier. The MCP audit entry omits arguments, credentials and results. Underlying domain events and normal route audits still apply.

The API exposes reviewed operations. Credential issuance and recovery, provider sign-in, SCIM provisioning, worker leases, secret-bearing integrations, server restore, browser device controls and raw binary or streamed transfers stay in their dedicated interfaces. A delegated token cannot sign in, mint another token or call REST directly.

### Upload audio for the soundboard

With `scene.create`, call `upload_audio_asset` or use `execute_action` with the action `postCampaignsCampaignIdAssetsUpload`. Supply a `campaignId`, a fresh `idempotencyKey` and a `body` with three fields.

| Field | Value |
| --- | --- |
| `name` | A filename ending in `.mp3` or `.wav`, up to 180 characters |
| `mimeType` | `audio/mpeg` or `audio/wav` matching the file |
| `base64` | Standard padded base64 without whitespace or a data URL prefix, up to 983,040 characters (720 KiB before encoding) |

The normal scanner, quota, deduplication and storage checks apply. New files go into the campaign’s `audio` folder. The tool does not change a map or start playback. With `scene.update`, add the track using `postCampaignsCampaignIdAudio`, a new retry key and the returned `data.asset.url`. Choose the track name, kind, loop and volume there. Use the soundboard’s file picker for larger files.

## Client protocol

Use stateless Streamable HTTP with JSON responses. POST one JSON-RPC 2.0 message at a time, with `Content-Type: application/json`, `Accept: application/json, text/event-stream` and `Authorization: Bearer <token>`. Never put a credential in the URL. Browser session calls also work with the normal cookie and origin checks.

Send `initialize` first. With OAuth enabled, the first unauthenticated request receives a discovery challenge. The server negotiates `2025-11-25`, `2025-06-18` or `2025-03-26`. Send the selected `MCP-Protocol-Version` on subsequent requests. Send `notifications/initialized` without an ID and expect an empty HTTP 202. The server supports `ping` and returns HTTP 405 to a GET for an unsolicited event stream. No MCP session header is needed.

Start with `tools/list` and call `list_campaigns`. Standard clients put `campaignId` in `params.arguments`. Clients that already pass `params.campaignId` may continue to scope listing and calls that way. Conflicting IDs are rejected.

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_campaigns","arguments":{}}}
```

For a direct write, use a unique `idempotencyKey`. Reuse the same key and identical inputs when retrying an uncertain delivery. For example, a player in the seeded campaign can roll initiative.

```json
{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"make_dice_roll","arguments":{"campaignId":"camp_demo","idempotencyKey":"initiative-8d315e9b","body":{"formula":"1d20+2","label":"Initiative"}}}}
```

For other actions, call `list_actions` with an optional `search` and continue with the returned `nextOffset` as `offset`. A `contextual` action requires a target-specific check. Use `describe_action` for its exact schema. Call `query_table` for GET operations and `execute_action` for writes. The server fixes the request method and URL. Supply only the named `path`, `query` and `body` fields from the schema.

```json
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"describe_action","arguments":{"campaignId":"camp_demo","action":"patchTokensTokenId"}}}
```

```json
{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"query_table","arguments":{"campaignId":"camp_demo","action":"getScenesSceneIdTokens","path":{"sceneId":"scn_vault_entry"}}}}
```

Use the token's current `updatedAt` from the read as `expectedUpdatedAt`. The timestamp below is illustrative.

```json
{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"execute_action","arguments":{"campaignId":"camp_demo","action":"patchTokensTokenId","path":{"tokenId":"tok_valen"},"body":{"x":200,"y":250,"expectedUpdatedAt":"2026-01-01T00:00:00.000Z"},"idempotencyKey":"move-a34fe882"}}}
```

Check `isError`. A direct action returns `status`, `data` and `replayed` in `structuredContent` and as JSON text. For a stale-write conflict, reload the record, review the change and send a new key only if the action still makes sense. Cancellation can stop waiting for a tool after a write has already committed. Verify state before issuing another command.

### Resources and prompts

Use `resources/list` and `resources/read` to retrieve permission-filtered JSON. Campaign resource URIs follow `otte://campaigns/{campaignId}/summary`, with additional resources for the board, combat, chat, journal and rules. `resources/templates/list` advertises individual scene, actor and token URIs. A resource read uses the corresponding existing visibility-filtered reader.

Use `prompts/list` and `prompts/get` for `encounter-design`, `session-recap`, `npc-generate` and `rules-lookup`. Pass a string `campaignId` and optional `focus`. Retrieving a prompt makes no changes.

### Connection management API

Use a real signed-in user session for these requests. The TypeScript client provides `listMcpGrants`, `createMcpGrant` and `revokeMcpGrant`. OAuth integrations can use `mcpResourceMetadata`, `mcpAuthorizationMetadata`, `registerMcpClient` and `exchangeMcpCode`. The signed-in consent screen uses the same API as `previewMcpConsent` and `decideMcpConsent`.

| Request | Result |
| --- | --- |
| `GET /api/v1/auth/mcp-grants` | Active grants for this account, without credentials |
| `POST /api/v1/auth/mcp-grants` | Send `name`, `lifetimeHours` (1–720) and `expectedSessionId` from the current session. Pass `expectedOrganizationId` to guard against a workspace switch. Eligible admins may add `administration` of `workspace` or `server`. Returns `grant` and the one-time `token` |
| `DELETE /api/v1/auth/mcp-grants/{grantId}` | Revokes an owned grant and returns its public details |
