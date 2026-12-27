import { PrepLabel } from "../prep-actions.js";
import { usePaletteTarget } from "../palette-launch.js";
import type { PageClipResult } from "@open-tabletop/api-contracts/page-clip";
import { ScanLine } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { createPortal } from "react-dom";

const PageClipDialog = lazy(() => import("../page-clip-dialog.js"));

type Props = {
  campaignId: string;
  campaignUpdatedAt: string;
  disabled: boolean;
  onImported(result: Extract<PageClipResult, { destination: "scene" }>): void;
  refresh(): Promise<void>;
};

export function PhotoMapLauncher({ campaignId, campaignUpdatedAt, disabled, onImported, refresh }: Props) {
  const [open, setOpen] = useState(false);
  usePaletteTarget("photo-map", !disabled, () => setOpen(true));
  return <>
    <button type="button" className="ghost-button" aria-haspopup="dialog" disabled={disabled} onClick={() => setOpen(true)}
      title={disabled ? "Save or discard scene edits first" : "Fit a square grid to a tilted photo or scan"}>
      <ScanLine size={16} aria-hidden="true" /> <PrepLabel short="Photo">Straighten photo</PrepLabel>
    </button>
    {open && createPortal(<Suspense fallback={<span role="status">Opening photo map…</span>}>
      <PageClipDialog squareMap campaignId={campaignId} campaignUpdatedAt={campaignUpdatedAt} refresh={refresh}
        access={{ scene: !disabled, handout: false }} close={() => setOpen(false)} saved={(result) => {
          setOpen(false);
          if (result.destination === "scene") onImported(result);
        }} />
    </Suspense>, document.body)}
  </>;
}
