/** Ephemeral browser media negotiation. Never part of a snapshot, event or archive. */
export type TableCallMode = "direct" | "relay";
export type CallVideo = "off" | "camera" | "screen";
export interface CallMedia {
  mic: boolean;
  video: CallVideo;
}
export interface CallPeer extends CallMedia {
  /** New opaque id each time a person changes audience. */
  id: string;
  userId: string;
  name: string;
}
export type CallSignal =
  | { kind: "description"; type: "offer" | "answer"; sdp: string }
  | { kind: "candidate"; candidate: string; sdpMid: string | null; sdpMLineIndex: number | null };

export type CallCommand =
  | { action: "join" | "leave" }
  | { action: "media"; id: string; media: CallMedia }
  | { action: "signal"; id: string; to: string; signal: CallSignal }
  | { action: "aside"; id: string; invite: string[] }
  | { action: "answer"; id: string; invitation: string; accept: boolean }
  | { action: "return"; id: string };

export interface CallAvailability {
  type: "available";
  mode: TableCallMode;
  hosts: string[];
  capacity: number;
  publicCount: number;
}
export interface CallInvitation {
  type: "invitation";
  invitation: string;
  host: string;
  guests: string[];
  validForMs: number;
}
export interface CallIceServer {
  urls: string[];
  username?: string;
  credential?: string;
}
export type CallEvent =
  | CallAvailability
  | CallInvitation
  | { type: "withdraw"; invitation: string }
  | { type: "joined"; id: string; mode: TableCallMode; servers: CallIceServer[] }
  | { type: "room"; id: string; private: boolean; peers: CallPeer[]; inviting: number }
  | { type: "signal"; id: string; from: string; signal: CallSignal }
  | { type: "issue"; reason: "expired" | "full" | "unavailable" | "duplicate" | "wait" | "denied" };

export interface CallEnvelope {
  channel: "table.call";
  campaignId: string;
  event: CallEvent;
}
