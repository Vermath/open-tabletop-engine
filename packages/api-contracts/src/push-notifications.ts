import type { PushTopics } from "./domain-types.js";
export type { PushTopics } from "./domain-types.js";

/** Sent by the browser's Push API. The endpoint is a private address for one device. */
export interface PushSubscribeRequest {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  topics: PushTopics;
  /** The `publicKey` this browser subscribed with. */
  senderKey: string;
}

export interface PushSettings {
  /** The key a browser needs before it can subscribe. */
  publicKey: string;
  /** Devices this account receives notifications on. */
  devices: number;
}

export interface PushDevice {
  id: string;
  topics: PushTopics;
}

/** Encrypted end to end, so a push service sees only its size and time. */
export interface PushMessage {
  title: string;
  body: string;
  /** Replaces an earlier notice about the same thing. */
  tag: string;
  /** A same-origin workspace hash. */
  path: string;
}

const topic = { type: "boolean" } as const;
const topics = {
  type: "object", additionalProperties: false, required: ["turns", "rolls", "sessions"],
  properties: { turns: topic, rolls: topic, sessions: topic },
} as const;

export const pushNotificationSchemas = {
  PushSubscribeRequest: {
    type: "object", additionalProperties: false, required: ["endpoint", "keys", "topics", "senderKey"],
    properties: {
      endpoint: { type: "string", minLength: 12, maxLength: 2048 },
      keys: {
        type: "object", additionalProperties: false, required: ["p256dh", "auth"],
        properties: { p256dh: { type: "string", minLength: 80, maxLength: 100 }, auth: { type: "string", minLength: 20, maxLength: 32 } },
      },
      topics,
      senderKey: { type: "string", minLength: 80, maxLength: 100 },
    },
  },
  PushSettings: {
    type: "object", additionalProperties: false, required: ["publicKey", "devices"],
    properties: { publicKey: { type: "string" }, devices: { type: "integer", minimum: 0 } },
  },
  PushDevice: {
    type: "object", additionalProperties: false, required: ["id", "topics"], properties: { id: { type: "string" }, topics },
  },
} as const;
