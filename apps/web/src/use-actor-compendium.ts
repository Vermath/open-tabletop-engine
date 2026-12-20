import { browserUuid } from "./browser-uuid.js";
import type { Actor, Item } from "@open-tabletop/core";
import { useEffect, useState, type RefObject } from "react";
import { apiGet, apiPost } from "./api.js";
import type { InspectorTab } from "./workspace-navigation.js";
import type { RulesCompendiumEntry } from "./actor-sheet-data.js";
import { errorMessage, formatCurrency, formatGp } from "./sheet-format.js";
import type { RefreshWorkspace, WorkspaceRequests, WorkspaceSelection } from "./use-workspace-requests.js";

interface ActorCompendiumOptions {
  campaignId: string;
  selectedActor?: Actor;
  blankCanvasDemoOpen: boolean;
  tab: InspectorTab;
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  runWorkspaceBoundAction: WorkspaceRequests["runWorkspaceBoundAction"];
  refresh: RefreshWorkspace;
  reconcileStaleWriteConflict(error: unknown): boolean;
  setStatus(message: string): void;
}

/** Item searches and purchases from the active sheet, separate from standalone compendium browsing. */
export function useActorCompendium(options: ActorCompendiumOptions) {
  const {
    campaignId, selectedActor, blankCanvasDemoOpen, tab, realtimeSelectionRef,
    runWorkspaceBoundAction, refresh, reconcileStaleWriteConflict, setStatus
  } = options;
  const scope = JSON.stringify([campaignId, realtimeSelectionRef.current.userId, selectedActor?.systemId]);
  const [catalog, setCatalog] = useState<{ scope: string; entries: RulesCompendiumEntry[] }>();
  const compendiumEntries = catalog?.scope === scope ? catalog.entries : [];
  const [compendiumSearch, setCompendiumSearch] = useState("");
  const [compendiumStatus, setCompendiumStatus] = useState("No compendium entry imported this session");

  useEffect(() => {
    if (blankCanvasDemoOpen || !selectedActor || tab !== "actors") return;
    let cancelled = false;
    apiGet<{ entries: RulesCompendiumEntry[] }>(`/api/v1/campaigns/${campaignId}/systems/${selectedActor.systemId}/compendium`)
      .then((result) => {
        if (!cancelled) setCatalog({ scope, entries: result.entries });
      })
      .catch((error) => {
        if (!cancelled) setCompendiumStatus(`Compendium unavailable: ${errorMessage(error)}`);
      });
    return () => {
      cancelled = true;
    };
  }, [blankCanvasDemoOpen, scope, campaignId, selectedActor?.id, selectedActor?.systemId, tab]);

  async function importCompendiumEntry(entry: RulesCompendiumEntry) {
    if (!selectedActor) return;
    const actor = selectedActor;
    try {
      await runWorkspaceBoundAction(
        (request) => apiPost<{ entry: RulesCompendiumEntry; item?: Item; actor: Actor; resolution: string }>(`/api/v1/campaigns/${request.campaignId}/systems/${actor.systemId}/actors/${actor.id}/compendium`, {
          entryId: entry.id,
          expectedUpdatedAt: actor.updatedAt
        }, { signal: request.controller.signal, idempotencyKey: `compendium-import:${browserUuid()}` }),
        async (imported, request) => {
          setCompendiumStatus(`${imported.entry.name} ${imported.item ? "added to sheet" : "applied to actor"}`);
          setStatus(`${imported.entry.name} imported`);
          await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
        }
      );
    } catch (error) {
      reportCompendiumError(error);
    }
  }

  async function purchaseCompendiumEntry(entry: RulesCompendiumEntry, quantity: number) {
    if (!selectedActor) return;
    const actor = selectedActor;
    try {
      await runWorkspaceBoundAction(
        (request) => apiPost<{ entry: RulesCompendiumEntry; purchase: { totalCostGp: number; currency: Record<string, number> }; item: Item; actor: Actor; resolution: string }>(`/api/v1/campaigns/${request.campaignId}/systems/${actor.systemId}/actors/${actor.id}/purchase`, {
          entryId: entry.id,
          quantity,
          expectedUpdatedAt: actor.updatedAt
        }, { signal: request.controller.signal, idempotencyKey: `compendium-purchase:${browserUuid()}` }),
        async (purchased, request) => {
          setCompendiumStatus(`${purchased.entry.name} purchased for ${formatGp(purchased.purchase.totalCostGp)}; ${formatCurrency(purchased.purchase.currency)} remaining`);
          setStatus(`${purchased.entry.name} purchased`);
          await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
        }
      );
    } catch (error) {
      reportCompendiumError(error);
    }
  }

  function reportCompendiumError(error: unknown) {
    if (reconcileStaleWriteConflict(error)) return;
    const message = errorMessage(error) + " Open the standalone Compendium tab to review duplicate or version choices.";
    setCompendiumStatus(message);
    setStatus(message);
  }

  return {
    compendiumEntries, compendiumSearch, setCompendiumSearch, compendiumStatus,
    importCompendiumEntry, purchaseCompendiumEntry, clearCompendiumEntries: () => setCatalog(undefined)
  };
}
