# Audio and Video Integrations

For music, effects, scene cues and each listener’s volume controls, see the [soundboard guide](../dogfood/soundboard.md). These features work independently of voice and video calls.

Choose a [built-in table call](#built-in-table-calls), a [shared room link](#supported-handoff-pattern) or an [embedded provider](#embedded-call-panel). Both call controls start disabled. The OpenTabletop API transports room membership and connection messages for built-in calls. Media travels between browsers, optionally through the host’s TURN relay.

## Built-in table calls

Each campaign has its own call. Up to eight signed-in campaign members with both `chat.read` and `chat.write` can join at once, including those in private conversations. A person occupies one seat per campaign. These limits keep the number of peer connections bounded. Large groups or tables that need centralized moderation can choose a separate meeting provider.

### Start a local call

Set `OTTE_TABLE_CALLS=direct` on the API and web processes, then restart both. Compose passes this setting to both containers. The desktop host reads it at startup. Camera, microphone and sharing need a secure context such as HTTPS or a loopback address. Use a browser that supports WebRTC. Browser and OS support for picking a screen varies, particularly on mobile and desktop wrappers.

1. From the rail choose **Table call**, or search for “voice” in the command palette. On narrow screens look for **Voice**. Read the connection notice before joining. Opening this panel does not enumerate devices, start a peer connection or request media.
2. Choose **Join muted**. You can listen with all inputs off. Choose **Unmute**, **Camera** or **Screen** to turn on a source. Sharing a tab or screen replaces the camera and sends video only. Cancel or stop the share to end it. Use **Inputs** to select a device. Changing a device switches it off.
3. For push to talk, open **Inputs**, enable **Push to talk**, then connect the mic. Hold **Hold to talk** or focus it and hold Space or Enter. Releasing, minimizing or leaving the control silences the mic. While connected in this mode the microphone can remain reserved by your browser. Disconnect it to release capture completely.
4. Adjust each speaker’s volume or silence them locally. If autoplay was blocked, select **Play audio**. Double-click the header or use **Minimize** to keep listening while you move tokens. Live capture indicators and **Leave table call** remain available. The rail launcher restores the panel.
5. To confer quietly, choose **Private conversation**, check the people you want, then **Invite and move**. Your devices stop and your old connections close. Invitees stay at the main table until they accept. Invitations expire in 45 seconds. Everyone starts muted in the new room. Return individually with **Return muted to table**. If a guest leaves, the people still in the private conversation stay there.
6. Leave before changing accounts. A campaign or session change, disconnect, revoked access, player preview, or loss of the server heartbeat ends capture. Reconnecting does not put you back into a conversation.

### Network choices

| Setting | Process | Behavior |
| --- | --- | --- |
| `OTTE_TABLE_CALLS` | API and web | Omit to disable. Set `direct` for direct connections or `relay` to require TURN. |
| `OTTE_TABLE_CALL_ICE_URLS` | API | Optional comma-separated list of up to eight STUN/TURN URLs. No external service is configured by default. |
| `OTTE_TABLE_CALL_TURN_SECRET` | API | Required for every TURN configuration. Use a random secret of at least 32 characters matching the coturn REST shared secret. Supply it from your secret manager. |

Direct mode can reveal a participant’s network address to other participants. On the same computer or LAN it can work without any extra servers. Across networks, NATs and firewalls may prevent direct paths. Supply your own STUN service for address discovery and a TURN service for fallback. A direct connection is still allowed in this configuration.

For relay-only mode, include only TURN URLs. For example, on the API use `OTTE_TABLE_CALLS=relay` and `OTTE_TABLE_CALL_ICE_URLS=turns:turn.example.org:5349?transport=tcp`, along with the API-only secret. Set `OTTE_TABLE_CALLS=relay` on the web host. Replace the example name with your host and configure working certificates, DNS, network rules, relay bandwidth and synchronized clocks. The relay sees client network addresses. The browser uses relay candidates only. Missing relay credentials, invalid URLs, or a STUN URL in relay mode disable calls. They never silently switch the room to direct mode.

The app displays configured service hostnames before join. It issues temporary credentials to joined seats, valid for one hour and refreshed after 45 minutes. A four-person call can send three outgoing copies of every active source from each participant. Close cameras or reduce the number of shares if your connection struggles.

### Privacy and operation

- This browser remembers push-to-talk mode for your campaign seat and saves volume and silence settings for each speaker you adjust. These choices follow a speaker into a private conversation. Clear them under [On this device](../api/device-storage.md) → **Audio cues and listening settings**. Rejoin to apply the reset. If browser storage is unavailable, check your settings after reconnecting.
- Joining never starts a microphone, camera or screen share. The app does not save input identifiers, capture consent, room membership, invitations or media to your device.
- The table service processes the participant’s identity, current audience, mic and video flags, peer descriptions and connectivity candidates in memory. It does not record media or write negotiation messages to chat, archives or replay. People on a call can still record what they see or hear with their own devices.
- The lobby displays the number of seats at the main table. Private room media and the participant list are available to that room. Each invitee sees who invited them and the names of any other invited guests. Switching rooms generates a new connection identity. Share only the tab or window intended for those participants.
- Use the same WebSocket origin as the campaign. In a separate reverse proxy, allow camera, microphone and display capture for `self` only when enabled, plus a trusted embed origin if also configured. Keep secrets off the web server. The project’s Node web server and nginx template set the appropriate headers.
- Run `pnpm e2e:calls` on a development checkout with dependencies and Chromium installed. For the built version, first build the web workspace and set `OTTE_TEST_BUILT_CALLS=true`. The test uses synthetic devices, two isolated seats, a real peer connection and an original chart painted on a canvas. Verify connectivity on the actual networks and browsers your players use before a live session.

## Supported Handoff Pattern

Use an external room provider such as Discord, Zoom, Google Meet, Jitsi, LiveKit, or a hosted WebRTC/SFU service. Share the room URL through one of the existing campaign-safe surfaces:

- Public or player-specific journal entry for standing campaign room links.
- Public chat message for session-start links.
- GM-only chat or GM-only journal entry for prep links.
- Invite or onboarding handout text for first-session instructions.
- Plugin command output for a provider-specific helper, as long as the plugin only emits reviewed chat/output and does not mutate campaign state directly.

Do not store provider secrets, moderator keys, recording links, or long-lived room admin URLs in public journal entries or chat. Use the provider dashboard or secret manager for those values.

## Identity Boundary

For shared room links and embedded providers, OpenTabletop authentication and provider authentication are separate boundaries.

- OIDC/SCIM can provision OpenTabletop users and roles, but it does not automatically grant access to a third-party meeting room.
- Prefer provider-side waiting rooms, passcodes, host controls, or domain restrictions for audio/video access.
- If the RTC provider supports OIDC/SAML, configure it independently against the same identity provider rather than reusing OpenTabletop bearer tokens.
- When posting room links, choose journal/chat visibility that matches the table audience.

## Deployment Boundary

Do not route media through the OpenTabletop API process. For self-hosted deployments:

- Terminate TLS for OpenTabletop and the RTC provider separately.
- Keep OpenTabletop websocket traffic on the documented API origin.
- Put TURN/STUN/SFU ports, DNS, and certificates under the RTC provider or separate media infrastructure.
- Monitor RTC health in the provider tooling, not the OpenTabletop job ledger.

## Embedded Call Panel

The web client can show a **Join call** control and open your provider's room in a movable panel beside the table. It is off by default: with nothing configured there is no control, no extra request, and no change to the security headers.

It works with any provider whose room page may be shown in a frame and that needs no token from OpenTabletop, for example a self-hosted Jitsi Meet or LiveKit Meet deployment. Providers that forbid framing (Discord, Zoom, Google Meet) only work as shared links.

### Configure

| Variable | Set on | Purpose |
| --- | --- | --- |
| `OTTE_CALL_EMBED_URL` | API and web server | Room URL. `{room}` is replaced with an opaque per-campaign room name. Without `{room}`, every campaign shares the one room. |
| `OTTE_CALL_ROOM_SECRET` | API | Required when the URL uses `{room}`. At least 32 characters; generate one with `openssl rand -base64 48`. |
| `OTTE_CALL_PROVIDER_NAME` | API | Name shown to users. Defaults to the provider's host name. |

```bash
OTTE_CALL_EMBED_URL=https://meet.example.com/otte-{room}
OTTE_CALL_ROOM_SECRET=<48 random bytes, base64>
OTTE_CALL_PROVIDER_NAME=Jitsi
```

The URL must be HTTPS (plain HTTP is accepted only for loopback development), must not contain credentials or a wildcard, and may use `{room}` in the path, query or fragment but not in the host. `{room}` is the only placeholder. With Docker Compose, set the variables in `.env`; they are passed to both services. The web server refuses to start with an invalid URL. The API treats an invalid or incomplete configuration as off and logs `Call embed is off: <reason>`.

### What users see

A campaign member gets a **Join call** button among the rail utilities. The first time, a notice names the provider and its host and says that voice and video go directly to it; the provider loads only after they choose **Join call**. That choice is remembered per provider in the browser, so later joins take one click. The panel can be dragged, resized, minimised (double-click its header), opened in a new tab, and closed, which leaves the call. Changing workspace mode does not end the call; reloading the page or switching campaign does.

### What is shared with the provider

- The room URL. The room name is an HMAC of the campaign id under `OTTE_CALL_ROOM_SECRET`: the same for every member of a campaign, different between campaigns, and not derivable from the campaign id without the secret.
- Nothing else from OpenTabletop: no session token, user id, display name, campaign id or referrer. Users type their own name in the provider.
- Whatever the user's browser sends to the provider directly once they join (IP address, the media itself).

### Security boundary

- `GET /api/v1/campaigns/{campaignId}/call` returns the room only to someone with `campaign.read` on that campaign.
- The web server adds the provider's origin, and only that origin, to `frame-src` in the content security policy, and delegates `camera`, `microphone` and `display-capture` to it in `Permissions-Policy`. The provider is never allowed as a script or connection source.
- The client embeds a room only if it is on the origin the server named, and frames it with `sandbox` (no top-level navigation), `referrerpolicy="no-referrer"`, and camera, microphone, screen-capture, fullscreen and autoplay permissions only.
- Anyone who knows a room URL can join that room as far as OpenTabletop is concerned. Use the provider's own lobby, passcode or authentication for access control, as described under [Identity Boundary](#identity-boundary).
- Rotating `OTTE_CALL_ROOM_SECRET` moves every campaign to a new room.

### If you run your own reverse proxy

The bundled web server and the Docker web image set the headers for you. If you serve the web bundle another way, add the provider's origin to `frame-src` and to `Permissions-Policy` yourself. `sh infra/docker/render-web-nginx-config.sh --print` shows the exact values for the current environment.

### Limits

- Not verified against a specific provider release; check that your provider's room page loads in a frame and that its join flow works inside the panel's sandbox.
- No moderation, recording, presence or mute state is read from or sent to the provider.
- The desktop host application does not set these headers yet.

## Provider Notes

Discord:
- Best fit for community campaigns that already use a server.
- Share channel or event links through a player-visible journal entry.
- Use Discord roles for voice permissions.

Zoom or Google Meet:
- Best fit for scheduled games with calendar invites.
- Store the attendee link in a player-visible handout.
- Keep host keys and recording management outside OpenTabletop.

Jitsi:
- Best fit for lightweight self-hosted or public-room handoff.
- Use room passcodes and lobby controls when available.
- If self-hosting, manage Jitsi persistence, TURN, and certificates independently.

LiveKit or another SFU:
- Best fit for custom hosted RTC.
- Treat room creation tokens as secrets.
- A plugin may generate a reviewed handoff message, but token minting should happen in a separate trusted service.

## Operational Checklist

Before a production session:

- Confirm the room URL works for a player account, not just the GM.
- Confirm audio/video access does not require OpenTabletop server-admin permissions.
- Confirm the room link is visible only to intended campaign members.
- Confirm the provider's recording, moderation, and retention settings match the table policy.
- Confirm the OpenTabletop session remains usable if the RTC provider is down.

## Explicit Non-Goals for v1

- Hosting an SFU or TURN infrastructure inside OpenTabletop.
- Minting provider tokens or signing users in to the provider.
- Recording storage or transcript ingestion from RTC providers.
- Provider-side moderation, kick/ban, or waiting-room controls inside OpenTabletop.
- Automatic calendar sync.
- Sharing OpenTabletop bearer tokens with audio/video providers.
