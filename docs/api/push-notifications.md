# Browser notifications

Open **Manage → Account → Notifications** and choose **Turn on notifications**. This device can then hear about:

- your character's turn in combat
- a check your GM asks for
- a session that starts within the hour. Players hear about a date after the GM shares it, unless they answered no.

Nothing appears while you are already looking at that campaign. A notification from another campaign still arrives. Signing out, losing your seat or choosing **Turn off** stops notifications for that device. **Send a test** checks the whole path.

Notifications need HTTPS and a current browser. On iPhone and iPad, add the table to the Home Screen first. The desktop app and tables opened under a shared relay path can't receive them.

## Privacy

The message is encrypted for your browser before it leaves the server. The browser's push service, such as Google, Mozilla, Apple or Microsoft, sees your device's address, the server's address and the time, but not the text. A notification contains the campaign name and your character's name. It never includes hidden rolls or difficulty targets.

Addresses stay in the server database. They are left out of campaign archives. Restoring a backup keeps the devices that are signed in now.

## Self-hosting

The server creates its sending key with the first device and needs no account with any push service. It must be able to reach `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `*.push.apple.com` and `*.notify.windows.com` over HTTPS. It refuses every other address.

| Variable | Use |
| --- | --- |
| `OTTE_WEB_PUSH_PRIVATE_KEY` | Optional P-256 private key as 32 bytes of base64url. Set it when several environments must share one key. Changing it means each device has to turn notifications on again. |
| `OTTE_WEB_PUSH_CONTACT` | Optional `mailto:` or `https:` contact for push services. The table's own address is the default. Apple refuses a contact that is neither. |

## API

All routes act on the signed-in account only.

- `GET /api/v1/notifications/push` returns `publicKey` and the number of `devices`.
- `POST /api/v1/notifications/push` saves this browser. Send `endpoint`, `keys` (`p256dh`, `auth`), `topics` (`turns`, `rolls`, `sessions`) and the `senderKey` it subscribed with. The same browser always gets the same ID. An account keeps its 10 most recent devices.
- `DELETE /api/v1/notifications/push/{subscriptionId}` removes a device.
- `POST /api/v1/notifications/push/{subscriptionId}/test` sends a test. It returns 404 if the browser has withdrawn its address.
