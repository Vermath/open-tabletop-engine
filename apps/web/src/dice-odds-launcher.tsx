import { usePaletteTarget } from "./palette-launch.js";
import { ChartColumn } from "lucide-react";
import { lazy, useState } from "react";
import { createPortal } from "react-dom";
import { DeferredPanel } from "./deferred-panels.js";
import "./dice-odds-launcher.css";

const DiceOddsDialog = lazy(() => import("./dice-odds-dialog.js"));

export function DiceOddsLauncher(props: { formula: string; onApply(formula: string): void; onReveal?(): void }) {
  const [open, setOpen] = useState(false);
  usePaletteTarget("odds", true, () => { props.onReveal?.(); setOpen(true); });
  return <>
    <button className="dice-odds-launcher" type="button" aria-haspopup="dialog" aria-label="Explore dice odds"
      title="Explore dice odds without rolling" onClick={() => setOpen(true)}>
      <ChartColumn size={14} aria-hidden="true" /> Odds
    </button>
    {open && createPortal(
      <DeferredPanel label="dice odds">
        <DiceOddsDialog initialFormula={props.formula} onApply={(formula) => { props.onApply(formula); setOpen(false); }} onClose={() => setOpen(false)} />
      </DeferredPanel>,
      document.body
    )}
  </>;
}
