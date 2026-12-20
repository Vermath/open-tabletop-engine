import { createContext } from "react";
import type { HistoryChange } from "./realtime-history.js";

export type ChatCorrection = Exclude<HistoryChange, { kind: "roll" }>;
type Listener = (change: ChatCorrection | { kind: "invalidate" }) => void;

/** A scene deletion can cascade to many messages. When access changes the
 * server can ask for a fresh projection without sending any record IDs. */
export function invalidatesEarlierHistory(type: string, refreshRequired: boolean) {
  return type === "scene.deleted" || (refreshRequired && type.startsWith("chat.message."));
}

// The live chat window stays bounded. An open history reader may have fetched
// older rows separately, so pass it authorized corrections without retaining a log.
export function createChatCorrections() {
  const listeners = new Set<Listener>();
  function invalidate() {
    for (const listener of listeners) listener({ kind: "invalidate" });
  }
  return {
    invalidate,
    publish(change: HistoryChange) {
      // A reroll can revise a previous record not included in the event.
      if (change.kind === "roll" && change.roll.heroicInspiration) return invalidate();
      if (change.kind === "delete" || (change.kind === "message" && change.edit)) {
        for (const listener of listeners) listener(change);
      }
    },
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export const ChatCorrections = createContext<ReturnType<typeof createChatCorrections>["subscribe"] | undefined>(undefined);
