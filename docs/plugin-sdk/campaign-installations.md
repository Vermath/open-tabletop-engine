# Manage campaign plugins

Use **Prep → Plugins → Manage installations** to inspect a campaign’s plugins, including grants for packages that have disappeared from the server. A missing package can still have data and proposals. The list also includes stored data left without a grant.

## Review a change

1. Check the campaign name, plugin ID, version, granted permissions, stored data size and counts of pending and approved proposals.
2. Choose **Uninstall** to review the effects. Leave **Keep a recovery for 7 days** selected if you might need the plugin again.
3. Choose **Confirm uninstall** or **Uninstall permanently**. Cancel leaves everything in place.
4. In **Recovery**, choose **Restore** to review the saved permissions and data, or **Discard recovery** to permanently delete the saved copy. Each action has its own confirmation.

The marketplace also offers **Review permissions** on an installed version. It opens the same review used to install that exact version. Reinstalling replaces the grant and invalidates outstanding work for the old grant. Review the capabilities you want to keep before you confirm.

| Operation | Required access |
| --- | --- |
| Inspect installations, install, uninstall, restore or discard | Campaign `plugin.install` |
| Inspect storage counts or remove, restore or discard stored data | Also `plugin.configure` for the person managing the campaign |
| Close pending or approved proposals during uninstall | Also `ai.applyChanges` |
| Read or edit individual storage entries | Both the caller and installed plugin must hold `plugin.configure` |
| Sync the marketplace registry for a campaign | Server admin and campaign `plugin.install` |

Restore an archived campaign before managing its plugins. Removing a campaign installation leaves the server package, marketplace review, trust policy, other plugins and other campaigns intact.

## What changes at uninstall

- The campaign loses every grant for this plugin ID. Event subscriptions and commands stop. Queued events and outstanding operations cannot transfer to another grant.
- Data leaves the plugin’s active storage. The installation review and its receipts contain counts, never storage keys, JSON values or proposal bodies.
- Pending and approved plugin proposals become rejected, with a history entry. Applied changes and audit history stay in place. An earlier proposal cannot write to a future installation through apply or revert.
- A saved recovery belongs only to the original campaign and organization. It preserves the exact grant, its original expiry if any, and stored data. Restoring issues fresh identities and storage revisions. Closed proposals stay closed.

Each campaign has **12 recovery slots**. One slot can hold up to **1 MiB** of grant and storage records. Saving a recovery requires one unexpired grant with a recorded package identity. Use permanent removal for malformed or duplicate grants. A full list never evicts an older recovery automatically.

A missing package can be recovered once the same package ID, version and checksum are available again. Restoration checks the current trust policy, marketplace review, compatibility and declared permissions. It cannot overwrite a newer installation or stored data. Restore or discard the saved copy before starting a fresh installation of that plugin.

After **7 days** recovery is unavailable. Expired rows are pruned on the campaign’s next successful plugin install or management command. Discard deletes a saved copy immediately. Deleting a campaign removes its recovery records. Campaign exports and duplicates exclude recovery data. Server backups retain their own snapshots according to storage policy. A normal SQLite restore preserves the live grant and recovery decisions and restores stored values from backup only for the same installation.

When importing an archive into an existing campaign, the live grants stay authoritative. Plugin data and open proposals from a different grant are skipped. Storage still requires `plugin.configure` on both sides and open proposals require `ai.applyChanges`. The import preview reports skipped plugin records. An older archive cannot reopen the proposals that uninstall closed.

## Typed client

An authenticated human operator can use `OpenTabletopClient` from `@open-tabletop/api-client`. This example separates review from confirmation so no request is sent while the operator is deciding.

```ts
const review = await client.campaignPluginReview(campaignId);
const item = review.items.find((row) => row.pluginId === pluginId && !row.recovery);
if (!item || item.blocked || item.recoveryBlocked) {
  throw new Error(item?.blocked ?? item?.recoveryBlocked ?? "No installation");
}

// Show the review and bind the confirmation to the current signed-in user.
const command = {
  action: "uninstall",
  confirmPluginId: item.pluginId,
  expectedUserId: userId,
  expectedUpdatedAt: review.campaignUpdatedAt,
  expectedRevision: item.revision,
  keepRecovery: true,
} as const;
const attempt = crypto.randomUUID();
const confirm = () => client.manageCampaignPlugin(campaignId, item.pluginId, command, attempt);
```

Call `confirm()` only after explicit review. If the outcome is uncertain, retry with the identical command and key. For restore or discard, fetch a new review and select the item with `recovery`. Use its current revision, set `action` to `"restore"` or `"discard"`, and send `recoveryId: item.recovery.id` in place of `keepRecovery`. Generate a fresh key for each new decision.

The REST equivalents are `GET /api/v1/campaigns/{campaignId}/plugins/manage` and `POST /api/v1/campaigns/{campaignId}/plugins/{pluginId}/manage`. The POST requires an `Idempotency-Key` of 8–160 characters. A changed campaign, grant, storage entry, proposal, package or recovery can produce **409**. Reload the review and confirm the new effects. **403** means the current account lacks access or no longer matches the review.

Sandboxed plugins continue to submit typed, permission-checked proposals through the existing bridges. Installation management grants no new plugin capabilities.
