# Give one token several faces

Use a sleeping statue and an awake sentinel on the same piece, or upload six different images for a die.

1. Add two to twelve permanent PNG, JPEG, WebP, GIF or AVIF images to the campaign’s Assets library.
2. As a GM, select a piece on the board. Open **Actors → Token settings → Set up token faces**.
3. Pick images, give them private labels and arrange the flip order with the arrows. Pick the thumbnail you want on the board, then **Save faces**.
4. In **Token settings**, choose any image, use **Next face** to cycle or **Roll face** for an equal chance at each image. A roll can land on the same face twice. It changes the picture without adding a roll to chat.
5. Board undo restores the previous image or list. Redo repeats the confirmed result. **Edit token faces → Remove list** keeps the current image and releases the other references.

When you edit a list, the current picture stays on the board unless you select a different face. This also applies to the default marker and artwork outside an existing list. On first setup with a default marker, the first image is preselected.

The token keeps its actor, HP, conditions, owners, position, permissions, vision and carried light. Pasting as a GM or copying a scene creates an independent list using the same campaign images. Remove an image from all face lists before archiving, deleting or expiring it.

## What a player sees

Token ownership lets a player see the currently displayed image wherever that token is visible. Private face labels, order and alternatives are available only to GM seats with scene and token editing and reveal permissions. A campaign image can also be accessible independently, for example in a shared handout or to someone with access to the campaign art library. Use neutral filenames. Switching faces cannot erase an image another person saw, saved or cached.

An archive containing the token includes its private labels and every face image. Share that archive only with trusted recipients.

## API notes

Send `PATCH /api/v1/tokens/{tokenId}` with an `Idempotency-Key`, the token’s `expectedUpdatedAt` and a standalone `faceChange`. To configure and display the first image in one action, use a body like this.

```json
{
  "expectedUpdatedAt": "2026-07-17T12:00:00.000Z",
  "faceChange": {
    "action": "set",
    "faces": [
      { "imageAssetId": "asset_stone", "label": "Asleep" },
      { "imageAssetId": "asset_fire", "label": "Awake" }
    ],
    "imageAssetId": "asset_stone"
  }
}
```

Other actions are `{"action":"show","imageAssetId":"asset_fire"}`, `{"action":"next"}`, `{"action":"roll"}` and `{"action":"set","faces":null}`. To retry a roll, resend the same key and payload. For a new roll, use a fresh key and the returned token revision, even if the face stayed the same.

For a new piece, `POST /api/v1/scenes/{sceneId}/tokens` accepts `tokenFaces` alongside normal creation fields. Both routes return a token with only its current `imageAssetId`. Authorized clients read `tokenFaceSets` in the campaign snapshot. Refresh after a token event carrying `refreshRequired` so a newly visible image becomes available and any previously visible one can leave the snapshot.
