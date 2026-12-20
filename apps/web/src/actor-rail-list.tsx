import type { Actor } from "@open-tabletop/core";
import { GripVertical, Swords } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { assetThumbnailUrl } from "./api.js";
import { type actorRoster, rosterVitals } from "./actor-rails.js";
import { actorRailSubtitle } from "./sheet-format.js";
import { startActorDrag } from "./token-drag.js";
import type { useInventoryActions } from "./use-inventory-actions.js";

type RowEvents = Pick<ReturnType<typeof useInventoryActions>, "handleRailItemDragOver" | "handleRailItemDragLeave" | "giveDroppedItemToActor" | "partyDropTargetActorId">;

export function ActorRailList(props: {
  roster: ReturnType<typeof actorRoster>;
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
  const { partyActors, adversaryActors, placed, portraits } = props.roster;
  const actors = props.adversaries ? adversaryActors : partyActors;
  return <div className="party-list">
    {actors.map((actor) => {
      const token = placed.get(actor.id);
      const portrait = portraits.get(actor.imageAssetId ?? "") ?? portraits.get(token?.imageAssetId ?? "");
      const src = portrait?.campaignId === actor.campaignId ? assetThumbnailUrl(portrait) : undefined;
      const hp = rosterVitals(actor, token, props.viewerId, props.manageCombat);
      const selected = actor.id === props.selectedId;
      const turn = actor.id === props.turnActorId;
      const draggable = props.allowPlacement && !token;
      const details = [turn && "Current turn", hp && `${hp.current} of ${hp.max} HP`, draggable && "Drag to place on the map"].filter(Boolean).join(" · ");
      return <button type="button" key={actor.id} aria-pressed={selected} aria-description={details || undefined}
        className={["party-row", selected && "selected", props.adversaries && "adversary", partyDropTargetActorId === actor.id && "drop-target"].filter(Boolean).join(" ")}
        title={[actor.name, details].filter(Boolean).join(" · ")} draggable={draggable}
        onDragStart={(event) => {
          if (!draggable) return event.preventDefault();
          startActorDrag(event.dataTransfer, actor, src, src ? portrait?.id : undefined);
        }}
        onDragEnter={(event) => handleRailItemDragOver(event, actor)}
        onDragOver={(event) => handleRailItemDragOver(event, actor)}
        onDragLeave={(event) => handleRailItemDragLeave(event, actor)}
        onDrop={(event) => giveDroppedItemToActor(event, actor)}
        onClick={() => props.selectActor(actor.id)}>
        <span aria-hidden="true" className={"party-avatar" + (props.adversaries ? " adversary-avatar" : "")}>
          {actor.name.slice(0, 2).toUpperCase()}
          {src && <img src={src} key={src} alt="" draggable={false} loading="lazy" decoding="async" referrerPolicy="no-referrer"
            onError={(event) => { event.currentTarget.hidden = true; }} />}
          {hp && <span className="party-health" data-low={hp.ratio <= .25 || undefined}
            style={{ "--health": hp.ratio * 100 + "%" } as CSSProperties} />}
        </span>
        <span className="party-label"><strong>{actor.name}</strong><small>{actorRailSubtitle(actor)}</small></span>
        {turn ? <Swords className="party-turn" size={15} aria-hidden="true" /> : draggable ? <GripVertical size={14} aria-hidden="true" /> : null}
      </button>;
    })}
    {!actors.length && props.children}
  </div>;
}
