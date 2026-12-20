import type { CampaignPresence, EngineEvent } from "@open-tabletop/api-contracts";

export type {
  EngineEventType,
  EngineEvent,
  CampaignPresence,
} from "@open-tabletop/api-contracts";
import { createId, nowIso } from "./ids.js";
import type { ID } from "./types.js";

export type RealtimePresenceEventType = "presence.snapshot" | "presence.joined" | "presence.updated" | "presence.left";

export interface RealtimePresenceEnvelope {
  channel: "presence";
  type: RealtimePresenceEventType;
  campaignId: ID;
  timestamp: string;
  /** Latest committed campaign event at subscription time, only on the initial roster. */
  eventSequence?: number;
  presence?: CampaignPresence;
  presences?: CampaignPresence[];
}

export const PRESENTATION_TTL_MS = 5 * 60_000;

/** A live, recipient-only message, never recorded in the campaign event log. */
export interface RealtimePresentation {
  channel: "presentation";
  campaignId: ID;
  id: ID;
  expiresAt: number;
  /** The active player seat checked by the server for this connection. */
  recipientSeat?: { id: ID; userId: ID; updatedAt: string };
  title: string;
  body: string;
  images: { assetId: ID; name: string }[];
}

export function createEvent<TPayload>(input: Omit<EngineEvent<TPayload>, "id" | "timestamp">): EngineEvent<TPayload> {
  return {
    ...input,
    id: createId("evt"),
    timestamp: nowIso()
  };
}
