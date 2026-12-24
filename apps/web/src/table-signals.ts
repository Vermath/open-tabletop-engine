import { momentImpactMs, parseMapMoment, parseTableSignal, type LiveMapMoment, type LiveTableSignal, type MapEffect, type MomentKind, type TableSignal } from "@open-tabletop/core";
import type { TableCue } from "./table-cues.js";
import { cameraLink } from "./map-camera.js";
import { tableStorageKey } from "./table-path.js";

export interface Aim { sceneId: string; effect: MapEffect | "spotlight" }
type Subscriber = (event: LiveTableSignal | null) => void;
type MomentSubscriber = (event: LiveMapMoment) => void;
type CueSubscriber = (cues: readonly TableCue[]) => void;
type Sender = (signal: TableSignal) => boolean;

// The transport and subscribers live for one signed-in table. Nothing is
// buffered across reconnects, scene switches or a change of viewer.
export function createTableSignals(campaignId: string, userId: string, status: (message: string) => void, apiBase = "") {
  const muteKey = tableStorageKey("otte:quiet-effects:" + userId);
  let muted = false;
  try { muted = localStorage.getItem(muteKey) === "yes"; } catch { /* session only */ }
  const listeners = new Set<Subscriber>();
  const moments = new Set<MomentSubscriber>();
  const cues = new Set<CueSubscriber>();
  let landing: { sceneId: string; at: number; kind: MomentKind } | undefined;
  const controls = new Set<() => void>();
  let send: Sender | undefined;
  let state = { muted, connected: false, aim: undefined as Aim | undefined };
  function update(next: Partial<typeof state>) {
    state = { ...state, ...next };
    for (const notify of controls) notify();
  }
  function broadcast(event: LiveTableSignal | null) {
    for (const subscriber of listeners) subscriber(event);
  }
  return {
    userId,
    camera: cameraLink(apiBase, campaignId, userId),
    connect(sender: Sender) {
      send = sender;
      update({ connected: true });
    },
    disconnect() {
      send = undefined;
      broadcast(null);
      update({ connected: false, aim: undefined });
    },
    subscribe(listener: Subscriber) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /** Attacks, spells and heals the server has already resolved. */
    subscribeMoments(listener: MomentSubscriber) {
      moments.add(listener);
      return () => { moments.delete(listener); };
    },
    /** Milliseconds until the latest blow lands on this map, so its damage number can wait for it. */
    landsIn(sceneId: string) {
      return landing?.sceneId === sceneId ? Math.max(0, landing.at - performance.now()) : 0;
    },
    /** The kind of moment that just played here, so a cue about the same event stays silent. */
    justPlayed(sceneId: string | undefined) {
      return landing?.sceneId === sceneId && landing && performance.now() - landing.at < 2500 ? landing.kind : undefined;
    },
    /** Steps, doors, loot and the rest: changes this browser noticed by itself. */
    subscribeCues(listener: CueSubscriber) {
      cues.add(listener);
      return () => { cues.delete(listener); };
    },
    showCues(fresh: readonly TableCue[]) {
      if (!state.muted) for (const subscriber of cues) subscriber(fresh);
    },
    observe(listener: () => void) {
      controls.add(listener);
      return () => { controls.delete(listener); };
    },
    state: () => state,
    mute(value: boolean) {
      try {
        if (value) localStorage.setItem(muteKey, "yes");
        else localStorage.removeItem(muteKey);
      } catch { /* The in-memory preference still works. */ }
      if (value) broadcast(null);
      update({ muted: value, aim: undefined });
    },
    aim(aim?: Aim) {
      if (!aim || (state.connected && !state.muted)) update({ aim });
    },
    send(signal: TableSignal) {
      if (state.aim) update({ aim: undefined });
      if (state.muted) {
        if (signal.kind === "sketch") status("Unmute party sketches to draw on the map.");
        return false;
      }
      if (send?.(signal)) return true;
      status("Reconnect to send reactions, effects or sketches.");
      return false;
    },
    receive(value: unknown, resyncing = false): boolean {
      if (!value || typeof value !== "object") return false;
      const data = value as Record<string, unknown>;
      if (data.channel === "table.moment") {
        const moment = parseMapMoment(data.moment);
        if (data.campaignId !== campaignId || !state.connected || resyncing || state.muted || !moment || typeof data.id !== "string") return true;
        landing = { sceneId: moment.sceneId, at: performance.now() + momentImpactMs(moment), kind: moment.kind };
        for (const subscriber of moments) subscriber({ channel: "table.moment", campaignId, id: data.id, moment });
        return true;
      }
      if (data.channel !== "table.signal" && data.channel !== "table.signal.rejected") return false;
      if (data.campaignId !== campaignId || !state.connected || resyncing || state.muted) return true;
      if (data.channel === "table.signal.rejected") {
        status(data.reason === "wait" ? "Take a beat before the next mark, reaction or effect." : "Keep the whole mark in view or check your table permissions.");
        return true;
      }
      const { id, displayName, userId: sender } = data;
      const signal = parseTableSignal(data.signal);
      if (signal && typeof id === "string" && typeof displayName === "string" && typeof sender === "string") {
        broadcast({ channel: "table.signal", campaignId, userId: sender, displayName, id, signal });
      }
      return true;
    },
  };
}

export type TableSignals = ReturnType<typeof createTableSignals>;
