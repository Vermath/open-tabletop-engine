# Desktop Hosting

The desktop app packages the API and built web client into Electron. It binds both servers to `127.0.0.1`, stores SQLite and files under the OS app data directory, and exposes games to remote players only when the host starts the managed relay or an optional Cloudflare Quick Tunnel. The API uses a new port on each launch. The app saves the first available web port for the profile so private notes, drafts and preferences remain available after quitting and reopening.

The web server binds before API startup so the desktop can configure its exact browser origin. Blank `OTTE_WEB_ORIGIN` and `OTTE_PUBLIC_URL` values default to that address; explicitly configured values and CDN settings remain honored. The assigned browser origin is added to the existing `OTTE_CORS_ALLOWED_ORIGINS` list. Default signed image URLs use the bundled web proxy, while cookie origin checks and the content security policy remain enforced.

Consumer desktop defaults:

```bash
OTTE_ASSET_STORAGE=local
OTTE_AI_PROVIDER=disabled
OTTE_DEMO_SEED=false
NODE_ENV=production
```

Data layout under Electron `userData`:

- `desktop-web-port` (this profile’s loopback web port)
- `desktop-relay-address.json` (this table’s public link and the private token that publishes it)
- `desktop-table` (marks a profile that has started successfully)
- `data/opentabletop.sqlite` (shared game state)
- `data/backups/` (SQLite recovery points, their manifests and paired asset snapshots)
- `data/asset-url-signing.key` (generated once on first start and reused)
- `uploads/`
- `plugins/`
- `logs/`
- `backups/` (exported diagnostics)

Quit OpenTabletop before copying the entire profile to a separate disk. Keep the database, signing key, uploads, plugins, browser state, port file and markers together. Protect the copy like a signed-in computer. Ask remote players to [export their personal notes and drafts](../api/device-storage.md#back-up-or-clear-your-work) separately. See [Backup and restore](./backup-restore.md) for shared recovery points.

If a restored profile has a missing or empty database, leave all files in place for the first restart. SQLite checks for an interrupted restore before the host checks the database. An established profile or an older profile with managed backups stops if the database is still missing or empty. This keeps the last good backup from being replaced by an empty campaign. Restore the complete matching copy before restarting. To intentionally start a new table, use a different empty profile.

Electron keeps [device-only data](../api/device-storage.md) under a browser origin that includes the port. Keep the profile and its port file together. If the address is busy, close the other copy of OpenTabletop or free the port and choose **Try again**. The app never loads somebody else’s listener. If the port file is damaged or missing from an established profile, restore it from a backup of that profile and retry. **Quit** leaves the saved address unchanged.

Older versions chose a new port at every start. Export your notes before closing an older version if possible. The first launch after upgrading establishes a stable address. It cannot automatically find copies left under older addresses. Keep a separate export when moving between profiles, machines or relay links. Campaign backups omit personal browser data.

The desktop generates its own cryptographically random asset URL signing key when `OTTE_ASSET_URL_SIGNING_SECRET` is not configured. Keep the key with the installation data; an invalid existing key fails startup instead of silently rotating it. Explicitly configured keys remain honored. The generated file uses mode `0600` on POSIX; Windows protects it through the data directory ACL. The key is never included in desktop status or exported diagnostics.

For a separate data directory, pass an absolute path when starting the executable:

```powershell
.\OpenTabletop.exe --user-data-dir="D:\OpenTabletopData"
```

The selected directory contains both campaign data and Electron browser state. Relative or empty paths are rejected. Omitting the flag preserves the normal OS userData location.

### Use a local Codex subscription

Desktop AI is off by default. To opt in for a launch, quit OpenTabletop completely and install the [Codex CLI](https://developers.openai.com/codex/cli/) on the host computer. Run `codex login status` in a terminal and verify that it reports **ChatGPT**. API key authentication can incur separate API charges. If the status shows an API key, run `codex logout` to switch the CLI account. When signed out, run `codex login`, choose **Sign in with ChatGPT**, and check `codex login status` again before starting the listener.

Start the listener in that terminal and keep it open during the game.

```sh
codex app-server --listen ws://127.0.0.1:4500
```

Launch the installed app from a second terminal.

**Windows** — Open PowerShell in the folder containing the installed `OpenTabletop.exe`. The app shortcut’s **Properties → Target** shows that location.

```powershell
$env:OTTE_AI_PROVIDER = "codex-app-server"
$env:OTTE_CODEX_APP_SERVER_URL = "ws://127.0.0.1:4500"
.\OpenTabletop.exe
```

**macOS** — Run the app’s executable from Terminal. Adjust the path if you installed it outside Applications.

```sh
OTTE_AI_PROVIDER=codex-app-server OTTE_CODEX_APP_SERVER_URL=ws://127.0.0.1:4500 \
  /Applications/OpenTabletop.app/Contents/MacOS/OpenTabletop
```

As the server admin, open **AI Studio → Set up AI** if prompted. Review what can be sent to OpenAI, choose a scope such as **Only what players can see**, then choose **Turn on AI**. Existing installation and campaign policies still apply. Only a server admin can start account sign-in. Everyone you authorize uses the host’s account and shares its limits.

In **AI Studio**, choose an Astra version listed under **AI model** or keep the recommended model. Open **Create → Sound** for effects or looping ambience. The default renderer uses your model to design a WAV that the desktop renders locally. The optional [Codex Sound integration](../ai/overview.md#sound-effects-and-ambience) requires a compatible installed tool. Set its two environment variables in the second terminal before launching OpenTabletop.

To check the connection, request a short effect such as a bronze bell, then preview it privately. A cached model list and a positive login status can outlast a session. If OpenAI rejects the session, sign in again with `codex login` on the host, restart the listener and try the effect again.

From a source checkout, run `pnpm e2e:codex:live` with the listener running. This opt-in check verifies ChatGPT authentication on the generation connection and makes one real request using the first available Astra model or the account default. Set `OTTE_CODEX_MODEL` to test a specific listed model. The check sends a fixed bell description, checks the resulting two-second WAV in memory and leaves campaigns untouched. It uses the host's subscription allowance and refuses API-key sessions.

Desktop never starts Codex automatically. It accepts only `ws://127.0.0.1:PORT`, `ws://localhost:PORT` (mapped to IPv4 loopback) or `ws://[::1]:PORT`. The default is port 4500 on IPv4. Invalid or remote addresses leave AI off. Never share the Codex listener through a tunnel. To return to local play without AI, quit the app, stop the listener with **Ctrl+C**, then reopen OpenTabletop normally from the desktop.

### Share a game from the desktop

Choose **Host** in the main navigation. On narrower windows, use the broadcast tower icon labeled **Desktop host**. Both methods hide the address until you choose **Show table address**, which reveals it without the invitation code. Closing this panel leaves sharing active. Reopen it and choose **Stop** to go offline. **Copy** includes your currently selected invitation for this campaign, or just the table address when no invitation is selected.

| Choice | Best for | Link lifetime |
| --- | --- | --- |
| OpenTabletop relay (default) | A regular group that wants to keep one URL and browser notebook | Reusable across sessions |
| Cloudflare Tunnel | A short trial or testing your table from another network | A new URL each time you start sharing |

The Cloudflare option uses [Quick Tunnels](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/). [Cloudflare Gateway](https://developers.cloudflare.com/cloudflare-one/traffic-controls/) filters outbound traffic. For hosting a game on your computer, Tunnel supplies the inbound web address.

1. Select **Cloudflare Tunnel**. Choose **Install cloudflared** once to download Cloudflare’s connector for this profile. No administrator rights, domain, Cloudflare account or router changes are needed. Installation does not share your game.
2. Review [Cloudflare’s terms](https://www.cloudflare.com/website-terms/) and choose **Share**. The app starts a temporary connection to Cloudflare. Choose **Cancel** to interrupt setup. Wait for **Connected** before copying the link.
3. A returning player can sign in at the table link. For each new player, open **Manage → People**, create an invitation and choose **Copy link**. The desktop’s **Copy** button also uses the current invitation. Send each invite privately to its intended player. Anyone with the table link can reach the sign-in screen. Normal account and campaign permissions apply.
4. Keep OpenTabletop open. If the computer sleeps or the network drops, wait for **Reconnecting** to clear. A stopped connector needs a new **Share** and a new URL. If setup fails, retry the install or switch **Share via** back to the relay.
5. Have players export personal notes and drafts using **My notes → Files** before you choose **Stop** or quit the app. Stopping closes the link immediately. A new URL uses a different browser origin, even on the same computer.

Cloudflare documents Quick Tunnels for testing and development. They have no uptime guarantee, support up to 200 simultaneous requests and do not support server-sent events. OpenTabletop uses WebSockets for realtime play. A Quick Tunnel sends traffic through Cloudflare and shares a network sign-in allowance across the group. Use the managed relay for persistent links.

#### Connector setup and maintenance

If Cloudflare cannot issue a link, check that the host can reach `api.trycloudflare.com` on HTTPS. If a link is issued but the connector cannot reach Cloudflare, check [outbound port 7844 for UDP or TCP](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/tunnel-with-firewall/). A browser may work through a web proxy while the connector cannot reach the network directly. On a restricted network, choose the relay. No inbound ports need to be opened.

- The app downloads a [pinned cloudflared release](https://github.com/cloudflare/cloudflared/releases/tag/2026.12.2) from Cloudflare’s GitHub releases into `tools/<version>` under the profile on supported Windows, macOS and Linux desktops. It verifies the published SHA-256 digest before installation and rechecks the executable before each use. On macOS it checks the archive and extracted binary separately. A different pinned version requires an explicit new install.
- For a managed installation, set `OTTE_CLOUDFLARED_PATH` to the absolute path of a [trusted cloudflared executable](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/) before launching OpenTabletop. The operator is responsible for that executable and updates. The desktop never chooses a command from a web page or searches the working directory.
- The connector receives an isolated loopback port, a separate loopback readiness endpoint and no named-tunnel configuration. The app opens only the assigned HTTPS host and random table path after the connector reports readiness. The API and renderer keep their local ports. Session cookies are scoped to the publication, and desktop diagnostics omit table URLs and invitations.
- To refresh the bundled release metadata, update `apps/desktop/src/cloudflare-helper.ts` using GitHub’s release asset sizes and digests plus Cloudflare’s executable checksums in the release notes. Validate target installers and run the desktop test suite before distribution.

### One relay link for the whole campaign

The first share with the OpenTabletop relay creates a public address and saves it in the profile. Later shares, app restarts and dropped connections use the same address, so players keep one link and one personal notebook. If the connection drops, the desktop shows **Reconnecting** and retries with growing pauses of up to 30 seconds. It also checks the connection when the computer wakes. Players who keep the table open rejoin when the host returns.

Choose **Replace link** to stop sharing and permanently disable the address, for example after a link was posted publicly. The next share creates a new one. If the relay no longer has the saved address, the desktop creates a new one and tells the host to send it out.

The relay checks the host every 30 seconds and closes a connection that has been silent for 90. It keeps an unused address for 90 days after the host was last connected, and one that no host ever connected to for 12 hours, then deletes the record.

Treat `desktop-relay-address.json` like a password. Anyone holding it can publish a table at your address.

The relay stores table slug metadata and host-token hashes only. Campaign state, assets, plugins, and backups remain on the host computer. The host desktop keeps an outbound WebSocket tunnel to the relay, and players join through `https://share.open-tabletop.org/t/{slug}/join?invite=oti_...`.

While Internet Sharing is connected, **Copy scene link**, **Copy character link** and **Copy journal link** use the current public table address. These links omit the invitation token. Recipients still need their own account and access to the requested record. Send players the new address after replacing a link.

Each address has a separate notebook for a remote player. Before replacing a link, let players [save a backup and any unfinished text](../api/device-storage.md#before-joining-a-new-link-or-changing-roles). Players can review a backup on the next link. **Stop** remains immediate and leaves device copies alone. A player with the live table still open can try **My notes → Files** in that tab before reloading. An unavailable invite page explains what to do without echoing the invitation.

When several players share an internet connection, they also share per-IP limits. Each one-minute window has three independent allowances.

| Requests | Limit per IP |
| --- | ---: |
| Direct downloads of fingerprinted client scripts, styles and fonts | 1,024 |
| Campaign snapshot, call state, character claims, transfers and worlds (GET or HEAD only) | 120 |
| All other traffic, including sign-in, invites, WebSocket connections, chat and table actions | 120 |

A WebSocket that sends more than 600 messages in ten seconds is closed.

Sign-in limits apply to each player separately. The relay gives the desktop an anonymous identifier for each network, derived with a key unique to the table, and never the address itself. The desktop accepts it only from a relay that replaces any value the browser sent, then signs it for its own API. Without this support, as with an older relay, all remote players share the desktop’s sign-in allowance.

Ordinary campaign refreshes leave room for the group’s next chat message or token move. Limits on simultaneous transfers, bytes, sockets and the host API still apply. Update a self-hosted Worker along with the desktop app to get these limits and preserve text WebSocket frames. The web client also reads events from older relays.

The desktop validates the assigned public address against the configured relay origin and table slug. Browser requests for the page, assets, API and WebSocket stay under `/t/{slug}/`. The tunnel checks a supplied browser origin before translating it for the local web server. It scopes session cookies to the publication path and preserves HttpOnly and Secure protections on HTTPS. A public deployment requires HTTPS.

Each publication has separate session, selection, draft and pending message keys. The offline worker and install manifest are disabled on relay paths. These measures prevent accidental collisions between tables. 

### Give each table its own origin

By default, all tables on a relay share one browser origin, so a modified host could run scripts that read what a player saved from another table. If people you do not know can host on your relay, turn on isolated origins:

1. Create a wildcard DNS record and TLS certificate for the table host names, for example `*.play.example.org`. Cloudflare’s free certificate covers one level below the zone, so `*.example.org` needs no extra certificate and `*.share.example.org` does.
2. Add a Worker route for the same wildcard.
3. Set `PUBLIC_TABLE_ORIGIN` to `https://{table}.play.example.org`. It must be the relay’s own host name or a parent domain, with `{table}` as the first label.
4. Update desktop hosts first. Older versions refuse an address outside `/t/`.

Each table then has its own storage, cookies and offline support, and the shared origin no longer serves table pages. Links from before the change redirect to the new address. Players sign in again there, and notes saved under the shared origin stay in that browser’s storage, so ask players to export them first.

To package the desktop app locally, run these commands from the repository root. The `dist` script builds the app and its workspace dependencies before packaging.

```bash
pnpm install --frozen-lockfile
pnpm --filter @open-tabletop/desktop dist --publish never
```

To compile without packaging, run `pnpm --filter @open-tabletop/desktop... build` after installing dependencies. The three dots include the API, web client and tunnel protocol.

Run `pnpm e2e:desktop` with Electron and Playwright Chromium installed. On a headless Linux worker use `xvfb-run -a -s "-screen 0 1536x1080x24" pnpm e2e:desktop`. The checks create temporary profiles and fictional tables, then remove them.

- A full quit and restart verifies the same web address, personal notes and drafts, and the shared message in SQLite. With retention set to one, the check removes the active database from a temporary profile, verifies the desktop host refuses to replace the database or the last backup, then restores the file and reopens the game.
- A local Wrangler instance handles an invitation and a phone-sized browser joins. The player reloads into chat with the browser HTTP cache disabled and sends a message. The host stops sharing at 200% zoom before the player returns to the notebook. The player checks the old link and exports a note and draft from the still-open table tab. No public relay is needed.
- Five players share a single relay address with a desktop GM. They listen for the GM’s message, send chat together, save private drafts and reload all five profiles. They resume chat and check all 14 public lines on the host. The test checks for private writing in network requests, WebSocket frames and SQLite.
- The Cloudflare journeys cover setup separately from sharing. A local connector fixture announces a temporary URL and readiness on loopback. The desktop generates an invitation, the player joins through the private test gate, and Stop shuts down the listener. No Cloudflare account, external tunnel or executable download is used.

For a separate live check, `pnpm e2e:cloudflare:live` downloads the pinned connector, opens a temporary public Quick Tunnel for a new test profile and joins a fictional game in Chromium. It checks the unshared root, invitation, realtime chat in both directions and the old link after Stop. It closes the apps and removes the temporary profile. Only run it when you intend to connect to Cloudflare. On headless Linux use `xvfb-run -a -s "-screen 0 1536x1080x24" pnpm e2e:cloudflare:live`.

These checks cover the development build. After packaging, run `pnpm e2e:desktop:packaged` to open the packaged app, create a campaign and find it again after a restart. CI does this on Linux for every change, and on Windows and both kinds of Mac when it builds installers. Verify signatures and a real public relay separately.

For an unpacked application directory without an installer, use `pnpm --filter @open-tabletop/desktop dist --dir --publish never`. Pass build flags directly after `dist`; an extra `--` separator reaches electron-builder as an end-of-options marker.

The packaged check writes `apps/desktop/release/packaged-runtime.json` from the running desktop process. Each desktop CycloneDX inventory combines the production package tree with that target's measured Electron, Chromium and Node versions. The generator rejects missing runtime evidence or a mismatch in operating system, architecture or app version.

`.github/workflows/desktop-release.yml` builds installers when you run it by hand, and publishes a release when you push a `desktop-v*` tag that matches the desktop package version. Publishing waits for every quality gate.

Without signing credentials the Windows installer and Mac disk images are unsigned. The Mac app gets a local signature because Apple silicon only runs signed code. A broken signature always fails the build. Set the repository variable `REQUIRE_DESKTOP_SIGNING=true` to require Authenticode and notarized Developer ID releases. Each checksum-protected provenance file records the observed signing status used in the release notes.

### Configure release signing

Configure one Windows signing provider in repository secrets.

- A certificate uses `WINDOWS_CSC_LINK` and its `WINDOWS_CSC_KEY_PASSWORD` if password-protected.
- Azure Trusted Signing uses `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_TRUSTED_SIGNING_ENDPOINT`, `AZURE_TRUSTED_SIGNING_ACCOUNT_NAME` and `AZURE_TRUSTED_SIGNING_CERTIFICATE_PROFILE_NAME`. The HTTPS endpoint must match the signing region. The publisher name is `OpenTabletop`.

On macOS, configure `MAC_CSC_LINK` with a Developer ID Application certificate and supply `MAC_CSC_KEY_PASSWORD` if needed. That signs both the app and disk image. To notarize, add one set of credentials.

- An Apple ID uses `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID`.
- An App Store Connect API key uses `APPLE_API_KEY` (the private .p8 text or an existing key path on the runner), `APPLE_API_KEY_ID` and `APPLE_API_ISSUER`.

The builder notarizes the app before packaging. The workflow separately submits the signed disk image and staples its ticket, then mounts the final image and checks the app inside. Both Gatekeeper assessments must pass for notarized releases. Partial or conflicting credential sets fail the build. Keep credentials out of configuration files and build artifacts.

### Open an unsigned installer

Download installers only from this repository's releases, and check the file against its SHA256SUMS list first.

- **Windows:** when SmartScreen appears, choose **More info**, then **Run anyway**.
- **Mac:** drag OpenTabletop to Applications and open it once. When macOS blocks it, go to **System Settings → Privacy & Security** and choose **Open Anyway**.

### Verify a signed download

On Windows, open PowerShell in the download directory and look for a `Valid` signature.

```powershell
Get-AuthenticodeSignature .\OpenTabletop*.exe
```

On macOS, use the actual filename for your version and processor. Verify the signed disk image, then open it and drag OpenTabletop into Applications. Adjust the app path if you installed it elsewhere.

```bash
image="$HOME/Downloads/OpenTabletop-0.4.0-arm64.dmg"
codesign --verify --strict "$image"
open "$image"
```

After copying the app, check its signature before opening it.

```bash
app="/Applications/OpenTabletop.app"
codesign --verify --deep --strict "$app"
```

If the release notes say **signed and notarized**, also verify the stapled ticket and Gatekeeper assessments. A signed-only release may have no ticket and may fail these assessments.

```bash
xcrun stapler validate "$image"
spctl --assess --type open --context context:primary-signature "$image"
spctl --assess --type execute "$app"
```
