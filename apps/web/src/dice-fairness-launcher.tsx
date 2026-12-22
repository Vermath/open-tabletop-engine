import { Scale } from "lucide-react";
import { lazy, useState } from "react";
import { DeferredPanel } from "./deferred-panels.js";
import { usePaletteTarget } from "./palette-launch.js";

const DiceFairnessDialog = lazy(() => import("./dice-fairness-dialog.js"));

export function DiceFairnessLauncher({ campaignId, onReveal }: { campaignId: string; onReveal?(): void }) {
  const [open, setOpen] = useState(false);
  usePaletteTarget("dice-record", true, () => { onReveal?.(); setOpen(true); });
  return <>
    <button className="dice-odds-launcher" type="button" aria-haspopup="dialog" aria-label="Open dice record"
      title="Repeated reviews, rerolls and results set by hand" onClick={() => setOpen(true)}>
      <Scale size={14} aria-hidden="true" /> Record
    </button>
    {open && <DeferredPanel label="dice record"><DiceFairnessDialog campaignId={campaignId} onClose={() => setOpen(false)} /></DeferredPanel>}
  </>;
}
