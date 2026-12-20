import type { PartyRollRequest } from "@open-tabletop/api-contracts";
import type { CampaignMemberInfo, Snapshot } from "./api.js";
import type { CatchUpNavigation } from "./live-table-actions.js";
import { partialRecapHistory, recapChat, recapRolls, recapRollText } from "./session-recap-sources.js";
import { tableStorageKey } from "./table-path.js";

type CatchUpSnapshot = Pick<Snapshot, "membershipScope" | "session" | "members" | "chat" | "rolls" | "history"
  | "journals" | "scenes" | "combats" | "actors">;

export interface CatchUpContext extends CatchUpNavigation {
  snapshot: CatchUpSnapshot;
  member: CampaignMemberInfo;
  requests: PartyRollRequest[];
  showMap?(): void;
  openRequest(id: string): void;
}

export interface CatchUpItem {
  kind: "chat" | "roll" | "journal";
  id: string;
  at: number;
  label: string;
  text: string;
}

/** Derive everything anew from this seat. In particular, never keep a copy of a message or note. */
export function catchUpProjection(snapshot: CatchUpSnapshot, member: CampaignMemberInfo, epoch: number, concealed: ReadonlySet<string>) {
  const { campaignId, userId, permissions } = member;
  const scope = snapshot.membershipScope;
  if (scope?.campaignId !== campaignId || scope.userId !== userId || scope.sessionEpoch !== epoch
    || snapshot.session?.user.id !== userId || member.user.id !== userId || !member.active || !permissions.includes("campaign.read")) return;

  const key = tableStorageKey("otte:catch-up:1:" + JSON.stringify([campaignId, userId, member.id, member.createdAt, member.role]));
  const timeline: CatchUpItem[] = [];
  const canReadChat = permissions.includes("chat.read");
  if (canReadChat) {
    const sources = {
      history: snapshot.history,
      chat: snapshot.chat.filter((row) => row.campaignId === campaignId),
      rolls: snapshot.rolls.filter((row) => row.campaignId === campaignId && !concealed.has(row.id)),
    };
    const names = new Map(snapshot.members.filter((row) => row.campaignId === campaignId && row.userId === row.user.id)
      .map((row) => [row.userId, row.user.displayName]));
    for (const message of recapChat(sources)) {
      if (message.userId !== userId) timeline.push({
        kind: "chat", id: message.id, at: Date.parse(message.createdAt),
        label: names.get(message.userId) ?? "Table", text: message.body.trim(),
      });
    }
    const linked = new Set(sources.chat.map((message) => message.rollId));
    for (const roll of recapRolls(sources, "public")) {
      if (roll.userId !== userId && linked.has(roll.id)) timeline.push({
        kind: "roll", id: roll.id, at: Date.parse(roll.createdAt),
        label: (names.get(roll.userId) ?? "Table") + " rolled", text: recapRollText(roll, "public"),
      });
    }
  }
  if (permissions.includes("journal.read")) {
    for (const note of snapshot.journals) {
      if (note.campaignId === campaignId && note.visibility === "public" && note.kind !== "folder") {
        timeline.push({ kind: "journal", id: note.id, at: Date.parse(note.updatedAt), label: "Shared journal", text: note.title });
      }
    }
  }

  const scene = permissions.includes("scene.read") ? snapshot.scenes.find((row) => row.campaignId === campaignId && row.active) : undefined;
  const combat = snapshot.combats.find((row) => row.campaignId === campaignId && row.active);
  // A filtered turn index can refer to a different creature. Use only the server's visible identity.
  const turn = combat?.combatants.find((row) => !row.hidden && row.id === combat.turnPresentation?.currentCombatantId);
  return {
    key,
    timeline: timeline.filter((row) => Number.isFinite(row.at)).sort((a, b) => b.at - a.at),
    partial: canReadChat && partialRecapHistory(snapshot, "public"),
    scene: scene && { id: scene.id, name: scene.name, worldId: scene.worldId },
    combat: combat && { id: combat.id, round: combat.round, turn: turn && { id: turn.id, name: turn.name } },
  };
}

export type CatchUpProjection = NonNullable<ReturnType<typeof catchUpProjection>>;

export function pendingChecks({ requests, member, snapshot }: CatchUpContext) {
  if (member.role !== "player" || !member.active || !member.permissions.includes("dice.roll") || !member.permissions.includes("actor.read")) return [];
  return requests.flatMap((request) => {
    if (request.campaignId !== member.campaignId || request.closedAt) return [];
    const actors = request.recipients.filter((row) => row.userId === member.userId && !row.result && !row.unavailable
      && snapshot.actors.some((actor) => actor.campaignId === member.campaignId && actor.id === row.actorId && actor.ownerUserId === member.userId));
    return actors.length ? [{ id: request.id, label: request.label, actors: actors.map((row) => row.actorName) }] : [];
  });
}

/** Only a time and opaque visible board positions go into storage. No text, actor names or roll results. */
export function boardPosition(view: CatchUpProjection, serverNow: number) {
  return {
    through: Math.max(serverNow, view.timeline[0]?.at ?? 0),
    scene: view.scene?.id ?? "",
    combat: view.combat?.id ?? "",
    round: view.combat?.round ?? 0,
    turn: view.combat?.turn?.id ?? "",
  };
}

export type BoardPosition = ReturnType<typeof boardPosition>;

export interface CatchUpCursor {
  key: string;
  mark: BoardPosition;
  mode: "live" | "away" | "bookmark";
}

/** Hold the last live position across disconnects and hidden tabs until the seat reviews new activity. */
export function advanceCursor(cursor: CatchUpCursor, position: BoardPosition, present: boolean, hasChanges: boolean): CatchUpCursor {
  if (!present) return cursor.mode === "live" ? { ...cursor, mode: "away" } : cursor;
  if (cursor.mode === "bookmark" || (cursor.mode === "away" && hasChanges)) return cursor;
  const { mark } = cursor;
  if (cursor.mode === "live" && mark.through === position.through && mark.scene === position.scene
    && mark.combat === position.combat && mark.round === position.round && mark.turn === position.turn) return cursor;
  return { key: cursor.key, mark: position, mode: "live" };
}

export function changesSince(view: CatchUpProjection, mark: BoardPosition) {
  const scene = !!view.scene && view.scene.id !== mark.scene;
  const combat = view.combat
    ? view.combat.id !== mark.combat || view.combat.round !== mark.round || (!!view.combat.turn && view.combat.turn.id !== mark.turn)
    : !!mark.combat;
  const items = view.timeline.filter((item) => item.at > mark.through);
  return { scene, combat, items, count: Number(scene) + Number(combat) + items.length };
}

export function loadPosition(key: string): BoardPosition | undefined {
  try {
    const raw = localStorage.getItem(key);
    if (!raw || raw.length > 4096) return;
    const value = JSON.parse(raw);
    if (Number.isSafeInteger(value?.through) && value.through > 0 && value.through <= 8_640_000_000_000_000
      && Number.isSafeInteger(value.round) && value.round >= 0 && typeof value.scene === "string"
      && typeof value.combat === "string" && typeof value.turn === "string") return value;
  } catch { /* The live tab still works with blocked storage or a damaged checkpoint. */ }
}

export function savePosition(key: string, position: BoardPosition): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(position));
    return true;
  } catch {
    return false;
  }
}
