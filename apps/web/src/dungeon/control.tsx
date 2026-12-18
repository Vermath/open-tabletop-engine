import type { Campaign, JournalEntry, UniversalVttImportResult } from "@open-tabletop/core";
import { Castle } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { createPortal } from "react-dom";

const DungeonDialog = lazy(() => import("./dialog.js"));

export interface DungeonTarget {
  campaign: Pick<Campaign, "id" | "name" | "updatedAt">;
  disabled: boolean;
  canWriteKey: boolean;
  local: boolean;
  onCreated(result: UniversalVttImportResult, localKey?: JournalEntry): void;
}

export function useDungeonBuilder(scope: string, target: DungeonTarget | undefined) {
  const [session, setSession] = useState<{ scope: string; launcher: HTMLButtonElement | null }>();
  useEffect(() => {
    if (session && (!target || session.scope !== scope)) setSession(undefined);
  }, [session, scope, target]);
  if (!target) return {};
  const open = target.disabled ? undefined : (launcher: HTMLButtonElement | null = null) => setSession({ scope, launcher });
  return {
    open,
    button: <button type="button" className="ghost-button" aria-haspopup="dialog" disabled={!open}
      title={!open ? "Save or discard scene edits first" : "Generate a connected map with doors, walls and lights"}
      onClick={(event) => open?.(event.currentTarget)}>
      <Castle size={16} aria-hidden="true" /> Build dungeon
    </button>,
    dialog: session?.scope === scope && createPortal(<Suspense fallback={<span role="status">Opening dungeon builder…</span>}>
      <DungeonDialog key={scope} {...target} launcher={session.launcher} onClose={() => setSession(undefined)} />
    </Suspense>, document.body),
  };
}
