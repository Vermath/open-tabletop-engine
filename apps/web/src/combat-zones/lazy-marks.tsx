import { lazy, Suspense, type ComponentProps } from "react";
import type { ZoneMarks } from "./markers.js";

const Marks = lazy(() => import("./markers.js").then(
  ({ ZoneMarks: marks }) => ({ default: marks }),
  // A map without its webs is still a map. Never take the board down with them.
  () => ({ default: (() => null) as typeof ZoneMarks }),
));

/** Most scenes have no lingering spell, so its drawings load with the first one. */
export function LazyZoneMarks(props: ComponentProps<typeof ZoneMarks>) {
  return <Suspense fallback={null}><Marks {...props} /></Suspense>;
}
