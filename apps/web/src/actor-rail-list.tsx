import type { Actor } from "@open-tabletop/core";
import { GripVertical, Swords } from "lucide-react";
import { memo, useMemo, type ReactNode } from "react";
import { actorPortraitImage, Portrait } from "./actor-identity.js";
import { type actorRoster, rosterVitals } from "./actor-rails.js";
import { useStableHandlers } from "./board-render-stability.js";
import { actorRailSubtitle } from "./sheet-format.js";
import { startActorDrag } from "./token-drag.js";
import type { useInventoryActions } from "./use-inventory-actions.js";

type RowEvents = Pick<ReturnType<typeof useInventoryActions>, "handleRailItemDragOver" | "handleRailItemDragLeave" | "giveDroppedItemToActor" | "partyDropTargetActorId">;
type Actions = Omit<RowEvents, "partyDropTargetActorId"> & { selectActor(id: string): void };
type Roster = ReturnType<typeof actorRoster>;

/** A move changes the token and roster objects, but not its owner's visible
 * health, portrait or permission to drag a new piece onto this scene. */
export function actorRailRow(actor: Actor, roster: Roster, viewerId: string, manageCombat: boolean, allowPlacement: boolean) {
  const token = roster.placed.get(actor.id);
  const portrait = actorPortraitImage(actor, token, roster.portraits);
  const hp = rosterVitals(actor, token, viewerId, manageCombat);
  return {
    actor, draggable: allowPlacement && !token, src: portrait?.src, assetId: portrait?.assetId,
    health: hp?.ratio, vitals: hp && `${hp.current} of ${hp.max} HP`
  };
}

const ActorRailButton = memo(function ActorRailButton({
  actor, draggable, src, assetId, health, vitals, selected, turn, adversary, dropTarget, actions
}: ReturnType<typeof actorRailRow> & {
  selected: boolean; turn: boolean; adversary?: boolean; dropTarget: boolean; actions: Actions;
}) {
  const { handleRailItemDragOver, handleRailItemDragLeave, giveDroppedItemToActor, selectActor } = actions;
  const details = [turn && "Current turn", vitals, draggable && "Drag to place on the map"].filter(Boolean).join(" · ");
  return <button type="button" aria-label={[actor.name, actorRailSubtitle(actor)].filter(Boolean).join(" ")} aria-pressed={selected} aria-description={details || undefined}
    className={["party-row", selected && "selected", adversary && "adversary", dropTarget && "drop-target"].filter(Boolean).join(" ")}
    title={[actor.name, details].filter(Boolean).join(" · ")} draggable={draggable}
    onDragStart={(event) => {
      if (!draggable) return event.preventDefault();
      startActorDrag(event.dataTransfer, actor, src, assetId);
    }}
    onDragEnter={(event) => handleRailItemDragOver(event, actor)}
    onDragOver={(event) => handleRailItemDragOver(event, actor)}
    onDragLeave={(event) => handleRailItemDragLeave(event, actor)}
    onDrop={(event) => giveDroppedItemToActor(event, actor)}
    onClick={() => selectActor(actor.id)}>
    <Portrait compact name={actor.name} src={src} adversary={adversary} health={health} />
    <span className="party-label"><strong>{actor.name}</strong><small>{actorRailSubtitle(actor)}</small></span>
    {turn ? <Swords className="party-turn" size={15} aria-hidden="true" /> : draggable ? <GripVertical size={14} aria-hidden="true" /> : null}
  </button>;
});

export function ActorRailList(props: {
  roster: Roster;
  adversaries?: boolean;
  selectedId?: string;
  turnActorId?: string;
  viewerId: string;
  manageCombat: boolean;
  allowPlacement: boolean;
  inventory: RowEvents;
  selectActor(id: string): void;
  children?: ReactNode;
}) {
  const { partyDropTargetActorId, handleRailItemDragOver, handleRailItemDragLeave, giveDroppedItemToActor } = props.inventory;
  const { roster, selectedId, turnActorId, viewerId, manageCombat, allowPlacement, adversaries, selectActor } = props;
  // Drag/drop checks must always see the latest inventory and permissions,
  // even while the same buttons remain mounted during chat and movement.
  const actions = useStableHandlers({ selectActor, handleRailItemDragOver, handleRailItemDragLeave, giveDroppedItemToActor });
  const rows = useMemo(() => {
    const actors = adversaries ? roster.adversaryActors : roster.partyActors;
    return actors.map((actor) => <ActorRailButton key={actor.id}
      {...actorRailRow(actor, roster, viewerId, manageCombat, allowPlacement)}
      selected={actor.id === selectedId} turn={actor.id === turnActorId} adversary={adversaries}
      dropTarget={actor.id === partyDropTargetActorId} actions={actions} />);
  }, [roster, selectedId, turnActorId, viewerId, manageCombat, allowPlacement, adversaries, partyDropTargetActorId, actions]);
  return <div className="party-list">{rows.length ? rows : props.children}</div>;
}
