# Universal VTT map import

In **Prep → Import map** or **Manage → Scenes → Import map**, choose or drop a Universal VTT file that you own or have permission to use. A campaign member with `scene.create` can import. The map stays on the device during review.

1. Check the artwork, wall lines, doors and light ranges. Use **Artwork only** to compare the original image. Zoom up to 8× and drag or use the arrow keys to inspect details. This preview shows the geometry, including the full radius of each light before walls and vision are applied.
2. Choose a name, rotation and pixels per cell. Changing scale resizes the image, walls, doors and lights together. **Auto** respects supported grid types and swaps flat and pointy hexes on a quarter turn. Hide the grid overlay if the map already has one.
3. Include or omit walls and lights independently. Some exporters encode windows as open doors. Choose **Turn open doors into windows** to make those openings transparent to sight while blocking movement. If the image contains baked lighting, check whether additional lights will brighten the map too much.
4. Choose **Dynamic lighting** or **Authored fog**, then **Import as new scene**. The server validates the export, checks the image against scanner and quota policies, stores or reuses a campaign image, and creates an inactive scene in one transaction. The active scene stays unchanged.

Review the result in Prep before activating. For dynamic lighting, give each player a token with vision and add light or darkvision as needed. For authored fog, cover hidden areas before activation. An empty fog layer reveals the whole map. Campaign archives preserve the imported scene and referenced image.

Open doors allow sight and [planned movement](../dogfood/movement-planner.md). Closing or locking one blocks both. If a closed door on an older import still allows passage, open and close it once in Prep to restore its blocking behavior.

## Limits and recovery

- Classic JSON `.uvtt`, `.dd2vtt` and `.df2vtt` versions 0.2 and 0.3 are supported. Use UTF-8 up to 8 MiB with one embedded, static base64 PNG or WebP up to 6 MiB. Remote URLs, animated images and ZIP bundles are rejected.
- Input and output images are limited to 40 million pixels with at most 32,768 pixels per side for PNG and 16,383 for WebP output. The host can set lower upload and storage limits. The importer can read 1–4,096 whole pixels per source cell, up to 20,000 combined wall segments including up to 2,000 portals, and 1,000 lights.
- The chosen layers must fit the scene budget of 512 combined walls and portals, 256 lights and two million estimated ray and segment checks. If the preview reports dense geometry, omit walls, portals or lights before importing.
- The importer subtracts the source crop origin, converts source grid units to pixels, clips wall segments to the image, and rotates clockwise. It preserves the crop offset, light range, shadow setting and color. Intensity is capped at one. Ambient color and unsupported exporter fields are reported in the review.
- If another editor changes the campaign, check the destination and select **Use latest revision** to confirm that change. Check the preview again before approval. If the request stops before confirmation, **Retry import** repeats the same request safely. If a completed import has since changed, check your campaign’s scenes before starting another import.

## API

`POST /api/v1/campaigns/{campaignId}/scenes/import-universal-vtt` requires an `Idempotency-Key` and the exact `expectedCampaignUpdatedAt` revision. Use the same key and payload for a lost response. Use a fresh key after editing a rejected request. A successful `201` response includes `scene`, `asset`, `campaignUpdatedAt`, `warnings` and `deduplicated`. The scene records the source filename, format, supplied attribution and chosen settings. The audit log stores a receipt and counts. It omits the embedded image bytes.

```ts
const request = {
  name: "Moonwell Archive",
  sourceFileName: file.name,
  document: await file.text(),
  expectedCampaignUpdatedAt: campaign.updatedAt,
  options: {
    rotation: 90, gridSize: 64, gridType: "square", showGrid: true,
    includeWalls: true, portals: "open_as_windows",
    includeLights: true, visibilityMode: "dynamic"
  }
} as const
const importKey = crypto.randomUUID()
const result = await client.importUniversalVtt(campaign.id, request, importKey)
```

Omitting `options` preserves the original scale, orientation and grid, includes all supported layers with open and closed doors, and selects dynamic lighting. The `portals` choices are `doors`, `open_as_windows` and `omit`. To build a local review, use `parseUniversalVtt(document)` followed by `layoutUniversalVtt(plan, options)` from `@open-tabletop/core` and verify that the embedded image decodes to the declared dimensions.

An optional `gmRoomKey` beside `document` creates a private journal and linked GM pins in the same transaction. Provide an `introduction` up to 600 characters and 1–20 `rooms`, each with a `label` up to 40 characters, a `note` up to 600 characters, and `x` and `y` in final scene pixels after any rotation or scaling. This option also requires `scene.update`, `campaign.update`, `token.reveal`, `journal.create`, `journal.read` and `journal.readSecret`. The server checks those permissions again on retries. Room notes stay in the journal.
