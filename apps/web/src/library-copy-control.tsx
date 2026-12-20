import { LibraryBig } from "lucide-react";
import { lazy, useState } from "react";
import { createPortal } from "react-dom";
import { DeferredPanel } from "./deferred-panels.js";

const LibraryCopyDialog = lazy(() => import("./library-copy-dialog.js"));

export function LibraryCopyControl(props: { campaignId: string; campaignName: string; refresh(): Promise<void>; openEncounter?(id: string): void }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="ghost-button wide" onClick={() => setOpen(true)}>
      <LibraryBig size={16} aria-hidden="true" /> Copy from another campaign
    </button>
    {open && <DeferredPanel label="campaign library">
      {createPortal(<LibraryCopyDialog {...props} close={() => setOpen(false)} />, document.body)}
    </DeferredPanel>}
  </>;
}
