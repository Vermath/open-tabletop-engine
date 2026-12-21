import { BookOpen, ClipboardList, UserPlus } from "lucide-react";
import { useState } from "react";
import type { Actor } from "@open-tabletop/core";
import type { CampaignMemberInfo } from "./api.js";
import { canReadActorSheet } from "./actor-rails.js";

export interface ActorEntryActions {
  onCreateCharacter?(): void;
  onPlanCharacter?(): void;
}

interface Options extends ActorEntryActions {
  deviceSeat?: CampaignMemberInfo;
  campaignId: string;
  currentUserId: string;
  actors: Actor[];
  actor?: Actor;
  sheetAccess: "choose" | "private" | "readable";
  onShowCharacter?(actorId: string): void;
}

/** Leave public identity and token controls in place. Only navigate when asked,
 * including when a GM has just created the player's first character. */
export function ActorEntry({ deviceSeat, campaignId, currentUserId, actor, actors, sheetAccess,
  onCreateCharacter, onPlanCharacter, onShowCharacter }: Options) {
  const [selection, setSelection] = useState("");
  const seat = deviceSeat?.active && deviceSeat.campaignId === campaignId &&
    deviceSeat.userId === currentUserId && deviceSeat.user.id === currentUserId ? deviceSeat : undefined;
  const player = seat?.role === "player" && seat.permissions.includes("actor.read");
  const mine = player ? actors.filter((row) => row.type === "character" && row.campaignId === campaignId &&
    row.ownerUserId === currentUserId && canReadActorSheet(row, currentUserId, seat.permissions)) : [];
  const hero = mine.find((row) => row.id === selection) ?? mine[0];
  const create = !actor && seat?.permissions.includes("actor.create") && onCreateCharacter;
  const plan = player && !hero && seat.permissions.includes("actor.updateOwned") && onPlanCharacter;
  const notice = actor && <p className="empty-state compact" role="status" aria-label="Private character sheet">
    {sheetAccess === "choose" ? "This sheet is private. Choose a character from the map if your GM has offered one."
      : "This sheet is private. Ask your GM to share it with you."}
  </p>;
  if (!create && !plan && !(hero && onShowCharacter)) return notice || <p className="panel-empty">No actor selected.</p>;

  const action = hero && onShowCharacter ? <>
    {mine.length > 1 && <select aria-label="Your character" value={hero.id} onChange={(event) => setSelection(event.currentTarget.value)}>
      {mine.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
    </select>}
    <button className="primary-button" type="button" onClick={() => {
      // Selection remounts the inspector body. Leave keyboard focus on its active tab.
      document.getElementById("inspector-tab-actors")?.focus({ preventScroll: true });
      onShowCharacter(hero.id);
    }}><BookOpen size={17} aria-hidden="true" /> Open {hero.name}</button>
  </> : create ? <>
    <p>Build your first character or assign one to a player.</p>
    <button className="primary-button" type="button" onClick={create}>
      <UserPlus size={17} aria-hidden="true" /> Create a character
    </button>
  </> : plan && <>
    <p>Plan a level 1 character for GM review or check a plan you’ve sent.</p>
    <button className="primary-button" type="button" onClick={plan}>
      <ClipboardList size={17} aria-hidden="true" /> Open character planner
    </button>
  </>;
  const guide = <section className="actor-entry" aria-label="Character options">
    <h3>{create ? "Start your party" : "Your character"}</h3>
    {action}
  </section>;
  return actor ? <>{notice}{guide}</> : <div className="panel-stack actor-sidebar-summary">{guide}</div>;
}
