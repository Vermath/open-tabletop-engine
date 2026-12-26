import { Copy, History, Printer } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import type { Actor, DeclarativeActorSheet, Item } from "@open-tabletop/core";
import { canReadActorSheet } from "./actor-rails.js";
import type { ActorCoreStatistics } from "./actor-sheet-model.js";
import type { ActorSheetQuickRoll } from "./actor-sheet-data.js";
import type { CampaignMemberInfo } from "./api.js";
import { seatStorageScope } from "./table-seat.js";

const CharacterWorkspace = lazy(() => import("./character-workspace.js"));

export interface CharacterChangeActions {
  onCharacterChange?(): Promise<unknown>;
  onShowCharacter?(actorId: string): void;
}

export interface PrivateCharacterSheet {
  actor: Actor;
  items: Item[];
  stats?: ActorCoreStatistics;
  systemLabel?: string;
  sheet?: DeclarativeActorSheet | { kind?: undefined; actorUpdatedAt?: string; quickRolls?: ActorSheetQuickRoll[] };
}

export type CharacterTool = "history" | "duplicate" | "print";
type Options = PrivateCharacterSheet & CharacterChangeActions & { seat: CampaignMemberInfo };

export function CharacterTools(props: Options) {
  const { actor, seat } = props;
  if (actor.type !== "character" || !seat.active || seat.campaignId !== actor.campaignId ||
    !canReadActorSheet(actor, seat.userId, seat.permissions)) return null;
  return <Tools key={JSON.stringify([...seatStorageScope(seat), actor.id, seat.permissions])} {...props} />;
}

function Tools({ seat, ...props }: Options) {
  const [tool, setTool] = useState<CharacterTool>();
  return (
    <div role="group" aria-label="Character tools" className="admin-actions">
      <button className="ghost-button small" type="button" onClick={() => setTool("print")} disabled={!props.sheet}>
        <Printer size={14} aria-hidden="true" /> Print character
      </button>
      {props.sheet?.kind !== "declarative-v1" && <button className="ghost-button small" type="button" onClick={() => setTool("history")}>
        <History size={14} aria-hidden="true" /> Level history
      </button>}
      {seat.permissions.includes("actor.create") && props.onCharacterChange && (
        <button className="ghost-button small" type="button" onClick={() => setTool("duplicate")}>
          <Copy size={14} aria-hidden="true" /> Duplicate
        </button>
      )}
      {tool && (
        <Suspense fallback={<span role="status">Loading character tools…</span>}>
          <CharacterWorkspace {...props} tool={tool} onClose={() => setTool(undefined)} />
        </Suspense>
      )}
    </div>
  );
}
