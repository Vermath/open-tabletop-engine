# Animated maps and weather

Turn an ordinary map into a rainy crossing, send snow across a pass, or let embers drift above a forge. You can use weather on a blank grid, a still image or a looping video.

## Set the weather

1. Select the weather icon beside the zoom controls. **Scene weather and motion** opens a preview for the current scene.
2. Pick **Rain**, **Storm**, **Snow**, **Mist** or **Embers**. Adjust **Intensity**. Storm uses stronger wind and heavier rain without lightning flashes.
3. Select **Apply weather** to share it with everyone viewing the scene. Escape discards the preview. To turn the effect off, select **Clear** and apply again.

Scene editors can change weather. Movement, sight, fog and game rules stay the same. Scene undo restores the previous weather.

## Add a video map

In **Manage → Scenes**, select your scene and use **Upload map & calibrate**. Choose a complete MP4 or WebM file with one video track, up to 25 MiB and five minutes. A host can set a lower upload limit. Keep each side at or below 4,096 pixels and each frame at or below 9,437,184 pixels. For a mixed group of devices, try a short 1080p loop using H.264 in MP4 or VP9 in WebM.

An empty scene adopts the map’s pixel dimensions. If the scene already has a map or placed content, you can keep the canvas and replace the map, make a separate scene at video size, or keep the file in the asset library. Keeping the canvas preserves the positions of tokens, walls, pins and roofs. Align the grid after a replacement.

Maps loop silently. Upload a file without audio if the sound should stay private. The campaign keeps the original bytes, including any audio track. Browsers decode the original video, so codec support depends on the device. If the video cannot play, try another encoding or upload a still image. Include the asset files when transferring a campaign archive.

## Pause motion

Players can use **Pause map motion for me** beside zoom. Scene editors find the same control inside **Scene weather and motion**. It pauses videos and weather and stops animated lights on this device. **Resume map motion for me** turns them back on. This choice stays local to the signed-in user and does not change other players’ views.

The board also pauses when hidden or off screen. With reduced motion enabled, video maps show a still frame and weather stays static. A reduced-motion preference takes priority over resume.

## For integrations

Upload raw bytes with `Content-Type: video/webm` or `Content-Type: video/mp4` to `POST /api/v1/campaigns/{campaignId}/assets/upload`. Use the returned asset ID as `backgroundAssetId`. The response includes `asset.video` with `width`, `height` and `durationMs`. The upload uses the campaign’s existing scanning, quota, deduplication and visibility rules.

Send a scene PATCH with the current `expectedUpdatedAt`, an `Idempotency-Key` header and a weather object such as `{"kind":"rain","intensity":62}` in the `weather` field. Intensity is a whole percentage from 1 to 100. Send `"weather": null` to clear the effect.
