import { Eye } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import type { Actor, Combat, Item, Scene, Token } from "@open-tabletop/core";
import type { CampaignMemberInfo } from "./api.js";
import { canReadActorSheet } from "./actor-rails.js";
import { seatStorageScope } from "./table-seat.js";
import type { UpdateInspector } from "./token-inspector-state.js";

const DetectionDialog = lazy(() => import("./detection-dialog.js"));

export interface DetectionToolsProps {
  seat: CampaignMemberInfo;
  scene: Scene;
  actor: Actor;
  token: Token;
  tokens: Token[];
  actors: Actor[];
  items: Item[];
  combat?: Combat;
  updateToken?: UpdateInspector;
  onCharacterChange?(): Promise<unknown>;
}

export function DetectionTools(props: DetectionToolsProps) {
  const { seat, actor, token, scene } = props;
  if (!seat.active || seat.userId !== seat.user.id || seat.campaignId !== actor.campaignId || scene.campaignId !== actor.campaignId ||
    scene.id !== token.sceneId || actor.id !== token.actorId || actor.systemId !== "dnd-5e-srd" ||
    !canReadActorSheet(actor, seat.userId, seat.permissions) || !seat.permissions.includes("token.read")) return null;
  const owner = seat.role === "player" && actor.ownerUserId === seat.userId && seat.permissions.includes("actor.updateOwned");
  const gm = ["owner", "gm", "assistant_gm"].includes(seat.role) && seat.permissions.includes("actor.readPrivate") &&
    seat.permissions.includes("actor.update") && seat.permissions.includes("token.update") &&
    seat.permissions.includes("scene.update") && seat.permissions.includes("token.reveal");
  if (!owner && !gm) return null;
  return <Launcher key={JSON.stringify([...seatStorageScope(seat), seat.permissions, scene.id, token.id, token.createdAt, actor.id, actor.ownerUserId])} {...props} />;
}

function Launcher(props: DetectionToolsProps) {
  const [open, setOpen] = useState(false);
  return <>
    <button className="ghost-button small" type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Eye size={14} aria-hidden="true" /> Hide &amp; Search
    </button>
    {open && <Suspense fallback={<span role="status">Loading private checks…</span>}>
      <DetectionDialog {...props} onClose={() => setOpen(false)} />
    </Suspense>}
  </>;
}
