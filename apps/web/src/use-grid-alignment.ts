import type { Scene } from "@open-tabletop/core";
import { useMemo } from "react";
import { alignmentSource, createGridAlignment } from "./grid-alignment.js";

export function useGridAlignment(scene?: Scene) {
  // An unrelated token update must not reset the GM's measurement.
  const source = scene && alignmentSource(scene);
  return useMemo(() => scene && createGridAlignment(scene), [source]);
}
