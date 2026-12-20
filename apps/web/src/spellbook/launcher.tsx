import type { Dnd5eSrdSpellClass } from "@open-tabletop/api-contracts";
import type { Actor, Combat, Item } from "@open-tabletop/core";
import { BookOpen, X } from "lucide-react";
import { lazy, Suspense, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { actorSpellPools } from "../actor-action-resources.js";
import type { ActorSheetQuickRoll, RulesCompendiumEntry } from "../actor-sheet-data.js";
import { DeferredPanelErrorBoundary } from "../deferred-panel-boundary.js";
import { useModalAccessibility } from "../modal-accessibility.js";
import "./launcher.css";

const Spellbook = lazy(() => import("./dialog.js"));

export interface SpellbookProps {
  actor: Actor;
  spells: Item[];
  catalog: RulesCompendiumEntry[];
  quickRolls?: ActorSheetQuickRoll[];
  classes?: Dnd5eSrdSpellClass[];
  combat?: Combat;
  targetActorId: string;
  consume: boolean;
  error?: string;
  onRetry(): void;
  onAction?(rollId: string, value?: string): void;
  onPrepare?(trigger: HTMLButtonElement): void;
}

export function SpellbookLauncher(props: SpellbookProps) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const close = () => setOpen(false);
  const modal = useModalAccessibility<HTMLDivElement>(close, { enabled: open, initialFocusRef: heading });
  const pools = actorSpellPools(props.actor);
  const remaining = pools.reduce((total, slot) => total + slot.current, 0);
  const max = pools.reduce((total, slot) => total + slot.max, 0);
  return <>
    <button type="button" className="ghost-button spellbook-launcher" aria-haspopup="dialog" ref={trigger}
      onClick={(event) => { event.currentTarget.focus({ preventScroll: true }); setOpen(true); }}>
      <BookOpen size={16} aria-hidden="true" /> Spellbook
      {max > 0 && <small>{remaining}/{max} slots</small>}
    </button>
    {open && createPortal(
      <div className="modal-backdrop spellbook-backdrop">
        <div ref={modal} className="modal-dialog sheet-spellbook" role="dialog" aria-modal="true" aria-label="Spellbook">
          <header>
            <h2 tabIndex={-1} ref={heading}>Spellbook <span>{props.actor.name}</span></h2>
            <button className="icon-button" type="button" aria-label="Close spellbook" onClick={close}><X size={18} /></button>
          </header>
          <DeferredPanelErrorBoundary label="spellbook">
            <Suspense fallback={<p role="status">Opening spellbook…</p>}>
              <Spellbook {...props} onClose={close} pools={pools}
                prepare={props.onPrepare ? () => { if (trigger.current) props.onPrepare?.(trigger.current); } : undefined} />
            </Suspense>
          </DeferredPanelErrorBoundary>
        </div>
      </div>,
      document.body
    )}
  </>;
}
