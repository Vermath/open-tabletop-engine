# Architecture Overview

OpenTabletop Engine follows the PRD's API-first shape:

- Browser client uses REST for domain CRUD and WebSocket events for permission-filtered realtime scene and campaign state.
- API server owns campaigns, worlds, scenes, actors/items, journals/handouts, sessions, encounters/combat, canonical memory, proposals, audit-friendly events, scoped import/export, durable system installations, plugin registries/event delivery, and AI thread entrypoints.
- Shared packages define stable contracts for core data, permissions, dice, plugins, systems, AI providers, API routes, and the TypeScript API client.
- Docker Compose starts MinIO, the single-writer API, and the web client. The API persists campaign state through the SQLite record store at `storage/opentabletop.sqlite`, with schema migrations in `apps/api/src/sqlite-store.ts`; MinIO/S3-compatible storage owns asset bytes. PostgreSQL and Redis are not implied by the shipped topology and should be added only if a measured future architecture requires them.

The AI agent's existing governed proposal and automatic-execution modes are both first-class product behavior. AI actions run under the caller's readable context, permissions, revisions, validation, and audit trail; proposal review is available when that mode is selected, not imposed universally. Plugin code uses typed, permission-checked application commands and never writes storage directly. Applying a proposal captures a domain-aware inverse change set so reviewed work remains auditable and reversible. AI provider context is built from the caller's readable state and approved canonical memory only; hidden prep and candidate/rejected/retconned facts are excluded.

Portable archives can cover a complete campaign, one dependency-closed world, or selected record collections. Operational authentication secrets, sessions, MFA, SCIM source data, plugin reviews, idempotency records, jobs, and organization records are never included in portable campaign exports.

## Browser navigation

Workspace addresses use `/#/c/<campaignId>/<workspace>[/<sceneId>][/<kind>/<id>]`. The workspace is `live`, `prep`, `manage` or `ai`. Live and Prep can select an `actor`, a `journal` entry or an allowed inspector `panel`. A fragment works on a static host and keeps record identifiers out of HTTP requests for the page. Copy controls construct a new Live Table address from the origin, campaign and requested record. They omit unrelated selections and all query parameters.

`workspace-route.ts` parses the fragment and resolves the destination against the signed-in seat’s current campaign list and permission-filtered snapshot. `use-workspace-history.ts` waits for campaign and scene changes before applying the inspector selection. It uses the usual navigation guards, replaces the startup address and records subsequent selections with the History API. Password reset, invite, SSO callback and table display addresses keep their own entry points. Following a link never grants access, modifies an existing record or activates a scene.

A direct link selects its campaign on the first request. During a campaign switch the app unmounts the prior table and gives editors an empty snapshot until the destination loads. Only then does it remember the campaign and scene on this device. If ordinary navigation fails, the browser requests the previous campaign again. After a committed copy, deletion or organization change, retry reads the selected workspace without repeating the write.

## Realtime state

The host registers an authorized socket and includes the current campaign `eventSequence` in its initial `presence.snapshot`. Sending the roster does not increment this number. If any events arrived between the initial HTTP read and connection, the browser requests a new snapshot for the current seat. An older host can omit the field. Clients continue to reconcile gaps in later events and on reconnect.

The browser applies supported realtime event payloads directly to its local snapshot and bounds high-volume chat and dice histories to 200 entries. Events that need derived data coalesce into narrow vision or lore reconciliation requests; unsupported or cascade-sensitive events fall back to one debounced campaign snapshot. A successful reconnect always performs a fresh permission-filtered snapshot before the UI reports the table ready. Campaign snapshots retain the complete active campaign graph but bound each append-only history collection after permission filtering, prioritizing actionable rows before the newest completed history and returning explicit total/returned/truncated metadata.
