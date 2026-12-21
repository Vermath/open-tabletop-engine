import type { AreaSpellCommand, DndRulesMutationUndoDescriptor } from "@open-tabletop/api-contracts";
import type { Scene } from "@open-tabletop/core";
import type { CampaignMemberInfo, Snapshot } from "../api.js";
import type { VisionReconciliation } from "../vision-reconciliation.js";

type Command<T = AreaSpellCommand> = T extends unknown ? Omit<T, "expectedUserId"> : never;

export interface CastTable {
  seat: CampaignMemberInfo;
  scene?: Scene;
  selectedTokenId: string;
  snapshot: Snapshot;
  visionStore: VisionReconciliation;
  refresh(): Promise<unknown>;
  onUndo(undo: DndRulesMutationUndoDescriptor): void;
}

export interface SpellActions {
  busy: boolean;
  send(command: Command, accepted?: () => void): void;
}

export type Name = (actorId: string) => string;
export type SendSpell = Parameters<SpellActions["send"]>[0];
