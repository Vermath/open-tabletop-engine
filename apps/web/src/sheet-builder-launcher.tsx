import { PanelsTopLeft } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import type { BuilderAccess } from "./sheet-builder-setup.js";

const LazySheetBuilder = lazy(() => import("./sheet-builder.js").then(({ SheetBuilder }) => ({ default: SheetBuilder })));

export function SheetBuilderLauncher(props: BuilderAccess) {
  const [open, setOpen] = useState<boolean>();
  return <>
    <button className="ghost-button wide" type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <PanelsTopLeft size={16} aria-hidden="true" />Sheet builder
    </button>
    {open !== undefined && <Suspense fallback={<p role="status">Opening sheet builder…</p>}>
      <LazySheetBuilder {...props} open={open} close={() => setOpen(false)} />
    </Suspense>}
  </>;
}
