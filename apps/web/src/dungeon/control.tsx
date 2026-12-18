import type { Campaign, JournalEntry, UniversalVttImportResult } from "@open-tabletop/core";
import { Castle } from "lucide-react";
import { lazy, Suspense, useRef, useState } from "react";
import { createPortal } from "react-dom";

const DungeonDialog = lazy(() => import("./dialog.js"));

export interface DungeonTarget {
  campaign: Pick<Campaign, "id" | "name" | "updatedAt">;
  disabled: boolean;
  canWriteKey: boolean;
  local: boolean;
  onCreated(result: UniversalVttImportResult, localKey?: JournalEntry): void;
}

export function DungeonLauncher(props: DungeonTarget) {
  const [open, setOpen] = useState(false);
  const launcher = useRef<HTMLButtonElement>(null);
  return <>
    <button ref={launcher} type="button" className="ghost-button" aria-haspopup="dialog" disabled={props.disabled}
      title={props.disabled ? "Save or discard scene edits first" : "Generate a connected map with doors, walls and lights"}
      onClick={() => setOpen(true)}>
      <Castle size={16} aria-hidden="true" /> Build dungeon
    </button>
    {open && createPortal(<Suspense fallback={<span role="status">Opening dungeon builder…</span>}>
      <DungeonDialog {...props} launcher={launcher.current} onClose={() => setOpen(false)} />
    </Suspense>, document.body)}
  </>;
}
