# Trace an uploaded battle map

Use **Prep → Trace map** to turn a still background into editable walls, doors and lights. Anyone who can update the scene can review a trace. The browser analyses the uploaded image on this device. It sends no map pixels to an AI service and leaves the campaign’s AI settings alone.

## Align a printed square grid

1. Upload a PNG, JPEG, WebP or AVIF still image as the scene background. On a square map, open **Calibrate grid** and choose **Find printed grid**. If you already placed points, clear them first.
2. Check the suggested intersections, cell count, spacing and origin. Adjust the coordinates or mark your own points if lines are missing or uneven. No settings change until you choose **Apply square grid**.
3. For manual alignment, [measure a block or span, set known spacing or align hexagons and diamonds](grid-alignment.md). A gridless map can still be traced.

## Review a trace

1. Open **Trace map**. Solid lines mark possible walls. Dashed openings are optional and start unchecked. Colored circles mark glows. Thin dotted marks show existing features, which are locked in this preview.
2. Try **Strong lines and glows** for a simpler draft, **Balanced** for a first pass, or **Fine detail** to see weaker candidates. Check or clear an entire type. Select any feature on the map or step through the list to fine-tune its position or exclude it.
3. Drag a handle or type scene-pixel coordinates. To add a wall or door, choose the tool and mark both ends. Hold Shift to draw along one axis. **Insert door** splits a selected wall around an open doorway. Uncheck **Door starts open** to block sight and movement immediately. Click once to add a light, then adjust its radius and color. **Place at center** also works with the keyboard.
4. Inspect entrances and corners at a higher zoom. **Undo trace edit** backs out one draft change. Close the dialog to discard all changes. Escape leaves a drawing tool before closing the preview.
5. Review the totals. Choose **Apply map trace** to append the selected features immediately. Choose **Refine in Walls & lights** to check sight, join corners, add windows, hide a door or adjust the glow before sharing. The full editor opens with the same selected feature if you included it. **Undo map edit** removes the whole transfer in one step. Choose **Save map edits** to publish.

Both paths leave map placement, grid size, offset, fog and tokens in place. **Undo scene edit** can restore the previous shared state. In Blank Canvas, changes stay in this tab.

Only features you include enter the [Walls & lights](walls-and-lights.md) draft. The scan preview expires when you close it. An existing device draft blocks the transfer. Save or discard that draft first. If another editor changes the scene, choose **Review latest**. Check their additions and move or exclude any overlaps. If the map or its scale changed, reopen Trace map.

## What works well

- Repeated thin square-grid lines, straight horizontal or vertical masonry with contrasting edges, and isolated colored lights work best. Curves, diagonals, heavy texture and labels need more manual work. A decorative glow can look like a light and a passage can resemble a door. Check every inclusion before sharing.
- Tracing uses a bounded working copy with at most 1,920,000 pixels and 1,800 pixels on the longest side. Original pixels and scene dimensions stay intact. Animated maps, SVG files and external image links are ineligible.
- Suggested light radii start at about two and a half cells. The browser estimates scale from printed lines, a calibrated square grid or the image dimensions. You can adjust each radius.

## Verification

The deterministic fixtures in `apps/web/src/map-trace/analysis.test.ts` exercise light and dark floor plans, noise, missing grid lines, a T junction, a passage and colored lights. All four room plans require seven matched walls with no extra walls at Balanced, endpoints within four pixels, and both glow centers within two pixels when present.

`tests/e2e/map-trace.spec.ts` checks both central doorways on the painted Ember Vault map, at least 80% recall and 60% precision against 16 marked glows, with a 26-pixel tolerance. It also checks a 47.5-pixel printed grid with an offset origin, zero suggested features on that grid, concurrent edits, phone controls and a single scene undo. These thresholds describe those fixtures. Other artwork may need more adjustments.
