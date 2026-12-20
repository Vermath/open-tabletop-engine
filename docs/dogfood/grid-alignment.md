# Match the board to a printed map grid

In **Prep**, select a scene and choose **Calibrate grid**. Uploading a background to the selected scene can open the same tool. Save any pending scene edits first. You need permission to update the scene.

Choose the printed **Grid shape**. Clear the points to start a new measurement. Drag the panel by its heading or minimize it for a clearer view of the map.

## Pick a measurement

- **Find printed grid** looks for evenly spaced square lines on a still image, on this device. Check the suggested points on the map. Clear the points to try a manual measurement.
- **Span** measures several cells in a straight line. On a square grid, drag between two intersections on one row or column, or tap each in turn. Enter the number of spaces between them. Eleven lines span ten cells.
- **Block** measures a square area. Drag across three cells in each direction from corner to opposite corner. If another count is easier to see, change **Cells per side**. The tool averages the two sides and rejects a rectangle.
- **Spacing** sets a known size in scene pixels. Enter a value such as `47.5` and tap a single square intersection to set the offset. For hexagons or diamonds, tap a cell center instead. Switching to **Spacing** after a successful measurement keeps the first marker in place.

For a flat-top hex grid, measure down a column of centers. For pointy-top hexagons, isometric diamonds or dimetric diamonds, measure along a row of centers. Count only steps on that straight line. The size is the distance between parallel hex faces or the horizontal width of a diamond.

## Refine before applying

1. Check the preview near both ends of the map. If lines drift apart, measure a longer span. If every line is off by the same amount, move the first marker in **Spacing**.
2. Drag a marker or focus it and use the arrow keys. Each press moves one scene pixel. Hold **Shift** for tenths. You can also enter the X and Y coordinates directly. Pinch to zoom on a touchscreen. A second finger cancels an unfinished drag.
3. Toggle **Preview grid on map** to compare with the printed lines. Clear **Show grid during play** if the artwork already shows a grid. Tokens will still snap and measurements will still use the new size.
4. Choose **Apply** to save the shape, spacing, origin and grid visibility. Closing the tool discards the preview. The image, canvas dimensions and placed pieces stay in place. Changing the grid can affect future movement, snapping and range calculations.

The grid follows the map axes. For a rotated scan or tilted photo, use [Prep → Straighten photo](../api/page-clips.md#straighten-a-photographed-grid) to mark four corners and create a separate calibrated map. For play without snapping, choose **Gridless** in scene settings. Once the map is aligned you can [trace its walls and lights](map-tracing.md).
