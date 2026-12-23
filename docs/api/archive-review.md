# Review an archive before importing

The Archives panel accepts streamed `.ottx` files and JSON `.ottx.json` files. Choosing a file sends it to your signed-in server for validation. It does not apply the archive. Use a trusted file and server, since full exports can contain GM notes, private rolls, chat and other table history.

## Choose the destination

In **Manage → Archives**, choose the import mode, select records if needed, then choose a file. The review identifies the archive and destination independently. It shows the original ID, revision date, system, records in scope, asset files, conflicting record IDs and dependency warnings. Long lists have page controls. Cancel to leave the campaign untouched.

| Mode | Result after confirmation |
| --- | --- |
| Start a new campaign from it | Opens a private, active copy with a new campaign ID and new record IDs. You own the campaign and its characters. You are its only member. Invite players when ready. |
| Update the campaign it came from | Uses the IDs in the file. Replaces conflicting records, inserts new ones and leaves unrelated records alone. |
| Add it only if nothing clashes | Requires every selected record to be new. A conflict disables confirmation. |
| Add what is new, keep what is here | Keeps the current versions of conflicting records and adds new records. |
| Dry run validation | Returns a report without an apply button. |

Only one scene can be active for the table. If an older backup would activate a second map, open **Manage → Scenes**, select the map that was active in the backup and choose **Show to players** before retrying. This switches the players' map immediately. To keep the current table unchanged, choose **Start a new campaign from it** instead.

If two maps are already marked active, select the one players should see in **Manage → Scenes** and choose **Save**. Saving that active map clears the others. Export a fresh archive after the repair. API clients can make the same repair by sending `active: true` and the selected map's `expectedUpdatedAt` to `PATCH /api/v1/scenes/{sceneId}` with a fresh `Idempotency-Key`.

If the file points to another campaign, check its name and ID carefully. Existing campaigns require `campaign.update` and preserve local ownership, membership, permissions and plugin grants. Additional restrictions on private content still apply. A full archive whose original campaign ID is absent can create a campaign under that ID and restore archived memberships. Use an independent copy to avoid carrying over accounts or memberships.

**Start a new campaign from it** requires one full campaign export. A world export or selected-records export cannot be used for an independent copy. Change the name in the review and select **Review new name** to check the revised destination. A copy assigns existing explicit token controls to you. Table rules arrive disabled. Imported card decks start shuffled, without old hands or discards. The receiving server must support any required game systems and versions.

With no existing campaigns, open **Manage → Campaign → Bring an existing campaign** to start from a file. A downloaded Blank Canvas or Ember Vault local campaign always opens as a new independent campaign. Repeated imports of those downloads create separate tables. The demo itself never uploads a file.

Copies with fresh IDs, including **Duplicate campaign**, carry over current sheets, items and the campaign's character review policy. D&D undo records, pending level-ups and character approvals belong to the original actors. Start a new level-up preview or submit a fresh character review in the copy. A full restore using original IDs retains the archived records.

An independent named import also resets delegated map and sheet controls. Install any plugins you want in the new table through the usual local review. Their grants, storage and outstanding proposals stay at the source. Completed proposal history, role grants and game content remain portable. This restriction is specific to named independent imports through `copyName`.

## Confirm and recover

**Import** sends the same file and options again. For a large streamed archive, allow time and bandwidth for both passes. The browser reads only the bounded metadata frame and streams the original file. The JSON compatibility path reads the complete file. The browser rejects JSON above 256 MiB, and the server can enforce a lower limit.

The server checks current permissions and the reviewed state again. Edits to a record being replaced, including a moved token or edited character, can invalidate a review even if the campaign revision is unchanged. A rejected confirmation requires a new review. If the network drops after confirmation, **Retry import** uses the same idempotency key and exact reviewed request, allowing the server to replay the original response.

A retry stays in memory for the current account, organization and table. Closing the Archives panel keeps it available. Changing workspace, signing out or reloading clears it. After losing a reply, check the destination and its **Import rollback history** before starting a new import. Review rollback impact before confirming with the operation ID. Recovery preserves conflicting later edits and can remove a campaign created by the import.

Rollback requires `campaign.update` for every affected campaign. A conflict marked `asset_bytes_changed` means the live file changed or the saved original is missing or failed its checksum. The server keeps the current file and its metadata together and can still roll back unrelated records. Have the operator verify the original against a [paired backup](../deployment/backup-restore.md), then preview the remaining changes again before confirming.

## HTTP and SDK clients

JSON clients send a wrapped request to `POST /api/v1/import/campaign`. Stream clients send the file as `application/vnd.open-tabletop.ottx-stream` to `POST /api/v1/import/campaign/stream` and put the same options in the query. Use comma-separated `collections` for streams. The typed client exposes these options through `importCampaign` and `importCampaignStream`.

For a reviewed existing-campaign import, send the source file with these options first.

```json
{
  "mode": "dry_run",
  "scope": "selected_collections",
  "collections": ["actors", "items"],
  "reviewFor": "upsert"
}
```

A successful dry run includes `review.mode`, `review.fingerprint` and `review.targets`. Each existing target includes `id`, `name` and `updatedAt`. Confirm only the intended single campaign. On approval, replay the source and selected options with `mode` set to the reviewed action. Omit `reviewFor`. Set `expectedReviewFingerprint` to the returned fingerprint and `expectedUpdatedAt` to the target's reviewed revision.

For an independent campaign, start with these options instead.

```json
{
  "mode": "dry_run",
  "reviewFor": "reject_conflicts",
  "scope": "all",
  "regenerateIds": true,
  "copyName": "The second expedition"
}
```

The name must contain 1–160 characters. An independent copy cannot touch existing records. Its target list is empty, so omit `expectedUpdatedAt` when applying. Send the same source, scope, `regenerateIds` and `copyName` with `mode: "reject_conflicts"` and the returned `expectedReviewFingerprint`. Read the final campaign ID from the committed response. IDs generated during a dry run are provisional.

Supply a distinct `Idempotency-Key` for each dry run and each approved write. Reuse a key only for an exact retry. The fingerprint binds the file, actor, workspace, selected action and affected destination records. It grants no permission. A stale fingerprint returns HTTP 409. Existing programmatic imports without the optional review fields retain their permission, conflict and revision requirements.
