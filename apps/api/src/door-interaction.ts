import { createTimestamped, type DoorInteraction, type DoorOffer, type Scene, type Wall } from "@open-tabletop/core";
import { boardPlayerSeat } from "./board-seat.js";
import { currentDoorRequest, doorManager, doorOccupied } from "./door-offers.js";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";

const requestLifetime = 120_000;

export function parseDoorInteraction(body: unknown): DoorInteraction | undefined {
  if (!isRecord(body) || Object.keys(body).some((key) => key !== "expectedUpdatedAt" && key !== "interaction")) return;
  const command = body.interaction;
  if (!isRecord(command)) return;
  const { action, requestId, open, tokenId, expectedTokenUpdatedAt, unlock } = command;
  const only = (...keys: string[]) => Object.keys(command).every((key) => key === "action" || keys.includes(key));
  if ((action === "use" || action === "ask") && typeof open === "boolean" && typeof tokenId === "string" && tokenId &&
      typeof expectedTokenUpdatedAt === "string" && expectedTokenUpdatedAt && only("open", "tokenId", "expectedTokenUpdatedAt")) {
    return { action, open, tokenId, expectedTokenUpdatedAt };
  }
  if (typeof requestId !== "string" || !requestId) return;
  if (action === "approve" && only("requestId", "unlock") && (unlock === undefined || typeof unlock === "boolean")) return { action, requestId, unlock };
  if ((action === "decline" || action === "withdraw") && only("requestId")) return { action, requestId };
}

interface Context {
  store: StateStore;
  userId: string;
  scene: Scene;
  wall: Wall;
  command: DoorInteraction;
  offers(playerId: string): DoorOffer[] | undefined;
}
type Outcome =
  | { error: string }
  | { queued: true }
  | { patch: { open: boolean; locked?: false } };

const unavailable = { error: "That interaction is no longer available. Check the token, door and current sight." };
const expired = { error: "The request expired or the map changed. Ask the player to try again." };

function operate(context: Context, open: boolean, unlock = false): Outcome {
  const { store, scene, wall } = context;
  if (open === !!wall.open || !!wall.locked !== unlock) return unavailable;
  if (!open && doorOccupied(store.state.tokens, scene, wall)) return { error: "The opening must be clear before closing." };
  return { patch: unlock ? { open, locked: false } : { open } };
}

/** A request changes only the private queue. Actual operation returns an
 * ordinary wall patch to the existing history, budget, audit and trigger path. */
export function interactWithDoor(context: Context): Outcome {
  const { store, userId, scene, wall, command, offers } = context;
  if (wall.concealed) return unavailable;
  const { state } = store;
  if ("requestId" in command) {
    const request = state.doorRequests.find((item) => item.id === command.requestId && item.sceneId === scene.id &&
      item.campaignId === scene.campaignId && item.wallId === wall.id && !item.declined);
    if (!request || !currentDoorRequest(store, request)) return expired;
    if (command.action === "withdraw") {
      if (request.userId !== userId) return expired;
      state.doorRequests = state.doorRequests.filter((item) => item !== request);
      return { queued: true };
    }
    if (!doorManager(store, userId, scene.campaignId)) return unavailable;
    if (command.action === "decline") {
      request.declined = true;
      request.updatedAt = new Date().toISOString();
      return { queued: true };
    }
    if (command.action !== "approve" || !offers(request.userId)?.some((offer) => offer.request?.id === request.id)) return expired;
    // A locked door needs a separate, explicit GM choice to release the lock.
    return operate(context, request.open, command.unlock);
  }
  const seat = boardPlayerSeat(store, userId, scene);
  if (!seat) return unavailable;
  const offered = offers(userId)?.find((offer) => offer.wallId === wall.id && offer.tokenId === command.tokenId);
  const token = state.tokens.find((row) => row.id === command.tokenId && row.sceneId === scene.id);
  if (!offered || !token || token.updatedAt !== command.expectedTokenUpdatedAt || command.open === offered.open) return unavailable;
  if (command.action === "use") return offered.access === "operate" ? operate(context, command.open) : unavailable;
  if (offered.access !== "ask") return unavailable;
  // Prune only on writes. Preview, observer and reconnect projections stay read-only.
  const live = state.doorRequests.filter((row) => Date.parse(row.expiresAt) > Date.now() &&
    (row.campaignId !== scene.campaignId || currentDoorRequest(store, row)));
  const pending = live.filter((row) => row.campaignId === scene.campaignId && !row.declined);
  if (pending.some((item) => item.userId === userId && item.sceneId === scene.id && item.wallId === wall.id)) {
    return { error: "You already asked about this opening. Wait for the GM or withdraw your request." };
  }
  if (pending.length >= 32 || pending.filter((row) => row.userId === userId).length >= 4) {
    return { error: "Too many pending requests. Wait for the GM to respond." };
  }
  state.doorRequests = live.filter((row) => !(row.declined && row.userId === userId && row.campaignId === scene.campaignId));
  state.doorRequests.push(createTimestamped("knock", {
    campaignId: scene.campaignId, sceneId: scene.id, sceneUpdatedAt: scene.updatedAt, wallId: wall.id,
    userId, memberId: seat.id, tokenId: token.id, tokenUpdatedAt: token.updatedAt, open: command.open, declined: false,
    expiresAt: new Date(Date.now() + requestLifetime).toISOString(),
  }));
  return { queued: true };
}
