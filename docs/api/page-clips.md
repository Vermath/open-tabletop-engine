# Clip a page

Open **Handouts → Clip a page** to prepare one page of your own material. Choose a local PDF, JPEG, PNG or WebP, or use **Take a photo** on a supported device. Files can be up to 48 MiB. Export password-protected PDFs or unsupported camera formats as a supported file first.

## Prepare the image

1. Use the arrows or enter a page number. Turn the page left or right to orient the text. Each page keeps its own edits while this dialog is open.
2. Drag around what to keep with **Crop**, or set the four pixel fields precisely. Zoom in for small details. The hand button pans a zoomed page.
3. **Cover** paints an opaque block over private details. Leave a margin around each spoiler. **Highlight** is translucent. Use **Draw** and **Label** to point out clues.
4. Choose **Preview** and inspect the final PNG at **Actual size**. Check all edges, labels and covered areas. Use **Edit** to return to the original while the dialog is open.

With the image focused, move the cursor with the arrow keys. Hold Shift for larger steps. Press Enter to begin and finish a mark, or once to place a label. Escape cancels a mark or exits panning. Ctrl or Command + Z undoes an edit. Add Shift to redo. A page accepts 100 marks and keeps up to 80 undo steps while active.

## Share only what you reviewed

- **Download PNG** works locally for anyone who can open the handout library. No campaign save is needed.
- **Save handout** creates a GM-only handout with the clipping and an optional caption. Use **Show to players** from the saved handout to present it to selected connected players for up to five minutes. The saved audience stays private.
- **Create map** adds an inactive gridless scene in Prep. Calibrate the grid there if needed. The current scene stays active.

The PDF.js worker loads from this application's own bundle when a PDF is selected. It reads local bytes without fetching document links or running a viewer, forms or scripting layer. Some annotations, fonts and embedded images may render differently. Review the result or use a photo. This workflow uses no AI service.

The browser paints the crop, marks and opaque covers onto one image and strips ancillary PNG chunks. Cropped and covered pixels, other pages, embedded text, source filename and original metadata stay out of the clipped file. Closing the dialog discards the editing session. Keep your original if you will need to edit it later.

## Straighten a photographed grid

Open **Prep → Straighten photo** to make a separate map from a scan, PDF page or camera photo. Use a flat surface with all four corners in view. This corrects perspective and rotation. A curled page or a strong fisheye lens can still leave bowed grid lines.

1. Tap four grid intersections clockwise, starting with the top left. They should form a rectangle on the physical map. Leave a margin around private notes. Drag the numbered handles to refine the selection. The magnifier shows the active point. Use the arrow pad or focus a handle and press arrow keys to move one pixel, or hold **Shift** for ten.
2. Use **Count squares** to look for repeated lines inside the four corners. Check the suggested columns and rows or enter them yourself. Count the squares along the top and down the side. For example, eleven vertical lines enclose ten columns. The gold guides follow the slant of the page. Heavy lines appear every five squares. Sides longer than 80 squares show the heavy lines only.
3. Use **Turn result** for a clockwise quarter turn. The corner numbers and square counts rotate together. **Preview** straightens just the selected area locally. Check edges at **Actual size** and use **Check grid** to compare the printed lines to the playing grid. **Edit** returns to the corners.
4. Download the PNG locally or give the map a title and choose **Create map**. Only the reviewed image, title, dimensions, grid size and campaign revision are needed to save. The original photo, filename and corner coordinates stay on this device. Closing before creation discards the session.

The new scene opens in Prep with square snapping and a hidden overlay so printed grid lines stay clear. The active scene stays on the table. Use [Calibrate grid](../dogfood/grid-alignment.md) to show the overlay or adjust the calibration. You can also [trace walls and lights](../dogfood/map-tracing.md) on the result.

## Saving through the API

`POST /api/v1/campaigns/{campaignId}/page-clips` accepts a `PageClipInput`. In the TypeScript client use `client.createPageClip(campaignId, input, idempotencyKey)`.

| Field | Requirement |
| --- | --- |
| `destination` | `handout` or `scene` |
| `title` | One line of up to 160 characters |
| `caption` | Optional for a handout only, up to 4,000 characters |
| `pngBase64` | A flattened PNG in standard base64 without a data URL prefix, up to 8 MiB decoded |
| `width` and `height` | Exact integer pixel dimensions, 1–4,096 per side and up to 8,388,608 pixels total |
| `squareGridSize` | Optional for a scene only. Whole pixels per square, 1–4,096. Both dimensions must be exact multiples, up to 200 squares on each side. Omit for a gridless scene. |
| `expectedCampaignUpdatedAt` | Current campaign revision from the reviewed snapshot |

Both saves require `scene.create` for the new image. A handout also requires `handout.create` and `handout.readSecret`. The server checks the PNG and dimensions, runs configured asset scanning and quota checks, and re-encodes the image on an opaque background. The asset, renditions, campaign revision and destination record are committed together. A `201` response includes the new asset, campaign revision and handout or scene. The audit entry omits title, caption and pixels.

Send a fresh `Idempotency-Key` per save. If a response is lost, retry the same request with that key. If the campaign changed, refresh and review the new revision before saving. For oversized PNGs the browser first reduces the flattened image to half size. Check the displayed dimensions and crop more tightly if needed.
