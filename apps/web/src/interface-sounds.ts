import type { Actor, Combat, Combatant, Scene, Token, UserPreferences } from "@open-tabletop/core";
import { loadEffects, playRecording, recording, type SoundLayer, type SynthLayer } from "./effect-samples.js";
export type { SoundLayer } from "./effect-samples.js";
import { actorHealth } from "./actor-rails.js";
import type { ListeningPreferences } from "./audio-cues.js";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

export const defaultInterfaceSounds = { enabled: true, volume: 0.24 };
export type InterfaceCue = "dice" | "turn" | "ping" | "critical" | "fumble" | "hurt" | "healed";
export type InterfaceSoundSave = { isCurrent(): boolean; onSaved(): void };

type Device = Pick<ListeningPreferences, "muted" | "masterVolume"> & { files?: boolean };
function audible(settings: NonNullable<UserPreferences["interfaceSounds"]>, device: Device) {
  return settings.enabled && settings.volume > 0 && !device.muted && device.masterVolume > 0;
}

export function interfaceTurnKey(combat?: Pick<Combat, "id" | "round">, combatant?: Pick<Combatant, "id">) {
  return combat && combatant ? JSON.stringify([combat.id, combat.round, combatant.id]) : undefined;
}

const cues: Record<InterfaceCue, readonly (readonly [frequency: number, delay: number, duration: number])[]> = {
  dice: [[155, 0, 0.035], [118, 0.055, 0.06], [83, 0.12, 0.07]],
  turn: [[440, 0, 0.13], [659, 0.08, 0.22]],
  ping: [[587, 0, 0.14], [784, 0.04, 0.13]],
  critical: [[523, 0, 0.16], [659, 0.07, 0.16], [784, 0.14, 0.18], [1047, 0.21, 0.42]],
  fumble: [[233, 0, 0.18], [208, 0.13, 0.18], [175, 0.26, 0.38]],
  hurt: [[110, 0, 0.09], [73, 0.03, 0.16]],
  healed: [[494, 0, 0.12], [622, 0.07, 0.24]],
};

function noise(audio: AudioContext, seconds: number) {
  const buffer = audio.createBuffer(1, Math.max(1, Math.ceil(audio.sampleRate * seconds)), audio.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const source = audio.createBufferSource();
  source.buffer = buffer;
  return source;
}

function synthesize(audio: AudioContext, layer: SynthLayer, start: number, volume: number, output: AudioNode, attack = Math.min(0.02, layer.lasts / 3)) {
  const { lasts, from, to } = layer;
  const at = start + layer.at;
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume * 0.13 * layer.level), at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + lasts);
  gain.connect(output);
  let source: AudioScheduledSourceNode;
  let filter: BiquadFilterNode | undefined;
  if (layer.wave === "noise") {
    filter = audio.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 0.9;
    filter.frequency.setValueAtTime(from, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + lasts);
    source = noise(audio, lasts);
    source.connect(filter).connect(gain);
  } else {
    const oscillator = audio.createOscillator();
    oscillator.type = layer.wave;
    if (from === to) oscillator.frequency.value = from;
    else {
      oscillator.frequency.setValueAtTime(from, at);
      oscillator.frequency.exponentialRampToValueAtTime(to, at + lasts);
    }
    oscillator.connect(gain);
    source = oscillator;
  }
  source.onended = () => { source.disconnect(); filter?.disconnect(); gain.disconnect(); };
  source.start(at);
  source.stop(at + lasts);
}

// iPadOS can advertise a desktop Mac even in Chrome. Load the WebKit adapter
// while opening the table, never await a module inside the activation event.
const appleTouch = typeof navigator !== "undefined" &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform)));
type AppleOutput = typeof import("./ios-effect-output.js").iosEffectOutput;
let openOutput: AppleOutput | undefined;
if (appleTouch) void import("./ios-effect-output.js").then(module => { openOutput = module.iosEffectOutput; }, () => {});

export function createInterfaceSoundPlayer(createContext: () => AudioContext, needsGesture = () => false, mobile = appleTouch) {
  let context: AudioContext | undefined;
  let output: GainNode | undefined;
  let primed = false;
  let started = false;
  let outputNode: AudioNode | undefined;
  let media: ReturnType<AppleOutput> | undefined;
  let check: ReturnType<typeof setTimeout> | undefined;

  function route(node: AudioNode) {
    outputNode = node;
    output?.disconnect();
    output?.connect(node);
  }

  function close() {
    clearTimeout(check);
    check = undefined;
    silence();
    media?.close();
    media = outputNode = undefined;
    void context?.close().catch(() => undefined);
    context = undefined;
    primed = started = false;
  }

  function unlock(gesture = false) {
    try {
      if (context?.state === "closed") close();
      const audio = context ??= createContext();
      primed ||= gesture;
      // A browser can leave resume() pending on pointerup until a trusted touchend.
      if (audio.state !== "running") {
        void audio.resume().catch(() => undefined);
        // On return from the background the page may still report sticky activation.
        // Don't queue remote steps on a frozen clock before the next touch.
        if (!primed && needsGesture()) return;
      }
      if (mobile) {
        if (gesture) {
          // Start a real source on the trusted event. A running context alone
          // does not establish that WebKit has started pulling audio frames.
          if (!started || audio.state !== "running") {
            const tick = audio.createBufferSource();
            tick.buffer = audio.createBuffer(1, 1, audio.sampleRate);
            tick.connect(audio.destination);
            tick.onended = () => {
              tick.disconnect();
              if (audio === context) started = true;
            };
            tick.start();
          }
          media ??= openOutput?.(audio, route);
        }
        media?.start(gesture);
        if (check === undefined) {
          const time = audio.currentTime;
          check = setTimeout(() => {
            check = undefined;
            // Drop the frozen queue. Reopen on the next gesture, never replay
            // missed moves when the OS releases its audio device.
            if (audio === context && audio.currentTime === time) close();
          }, 1500);
        }
      }
      return audio;
    } catch {
      // An unavailable output device must not interrupt a drag. Retry on the next gesture.
      return undefined;
    }
  }
  function connect(audio: AudioContext) {
    if (!output) {
      output = audio.createGain();
      output.connect(outputNode ?? audio.destination);
    }
    return output;
  }
  function silence() {
    output?.disconnect();
    output = undefined;
  }
  return {
    unlock: () => unlock(true), silence,
    layers(layers: readonly SoundLayer[], volume: number, buffer?: AudioBuffer) {
      if (volume <= 0 || !layers.length) return;
      const audio = unlock();
      if (!audio) return;
      const destination = connect(audio);
      const start = audio.currentTime + 0.01;
      for (const layer of layers) {
        if (!("effect" in layer)) synthesize(audio, layer, start, volume, destination);
        else if (buffer) playRecording(audio, buffer, layer, start, volume, destination);
        else for (const part of layer.fallback) synthesize(audio, part, start + layer.at, volume * layer.level, destination);
      }
    },
    play(cue: InterfaceCue, volume: number, allowed: boolean, buffer?: AudioBuffer) {
      if (!allowed || volume <= 0) return;
      const audio = unlock();
      if (!audio) return;
      const destination = connect(audio);
      const start = audio.currentTime + 0.015;
      if (buffer && (cue === "dice" || cue === "critical" || cue === "fumble")) {
        playRecording(audio, buffer, recording("dice", [], 0, .9, cue === "fumble" ? .85 : 1), start, volume, destination);
        if (cue === "critical") playRecording(audio, buffer, recording("critical", [], .18), start, volume, destination);
        if (cue !== "fumble") return;
      }
      const wave = cue === "dice" || cue === "hurt" ? "triangle" : "sine";
      for (const [frequency, at, lasts] of cues[cue]) {
        synthesize(audio, { wave, from: frequency, to: frequency, at, lasts, level: 1 }, start, volume, destination, 0.008);
      }
    },
    close,
  };
}

export function useInterfaceSounds(input: Device & {
  preferences: UserPreferences["interfaceSounds"];
  readDevice?: () => { prefs: Device };
  scene?: Scene;
  userId: string;
  combat?: Combat;
  combatant?: Combatant;
  tokens: readonly Token[];
  actors: readonly Actor[];
  onSettingsChange(settings: NonNullable<UserPreferences["interfaceSounds"]>, save: InterfaceSoundSave): void;
}) {
  const savedSettings = input.preferences ?? defaultInterfaceSounds;
  const [override, setOverride] = useState<{ userId: string; enabled: boolean }>();
  const overrideRef = useRef(override);
  const toggleVersion = useRef(0);
  const settings = override?.userId === input.userId ? { ...savedSettings, enabled: override.enabled } : savedSettings;
  const latest = useRef({ ...input, settings });
  useLayoutEffect(() => {
    latest.current = { ...input, settings };
    if (overrideRef.current?.userId !== input.userId) overrideRef.current = undefined;
  });
  useEffect(() => {
    setOverride((current) => current?.userId === input.userId ? current : undefined);
  }, [input.userId]);
  const [needsGesture] = useState(() => {
    const touch = globalThis.matchMedia?.("(any-pointer: coarse)");
    return () => appleTouch || !navigator.userActivation || !!touch?.matches;
  });
  const [player] = useState(() => createInterfaceSoundPlayer(() => new window.AudioContext(), needsGesture));
  const interacted = useRef(false);
  const bank = useRef<AudioBuffer | undefined>(undefined);
  const enabled = audible(settings, input);
  const atTable = Boolean(input.userId && input.scene);
  const files = enabled && input.files;
  useLayoutEffect(() => {
    if (!atTable || !window.AudioContext) return;
    const controller = new AbortController();
    const { signal } = controller;
    let started = false;
    function prepare() {
      if (started || !files || document.hidden || !(interacted.current || navigator.userActivation?.hasBeenActive)) return;
      started = true;
      void loadEffects(signal).then((buffer) => {
        if (!signal.aborted) bank.current = buffer;
      }, () => { /* Offline, blocked, or unsupported. The synthesized cue still plays on time. */ });
    }
    // The move is confirmed after the touch ends. Open the output in the trusted
    // gesture itself, including on WebViews without the User Activation API.
    function gesture(event: Event) {
      if (!event.isTrusted || document.hidden || ("key" in event && event.key === "Escape")) return;
      interacted.current = true;
      // Device changes are synchronous, but React may render after the click has finished.
      const current = latest.current;
      if (!audible(current.settings, current.readDevice?.().prefs ?? current)) return;
      if (event.type === "touchend" || needsGesture()) player.unlock();
      prepare();
    }
    const options = { signal, capture: true, passive: true };
    for (const name of ["touchend", "pointerup", "keydown"]) window.addEventListener(name, gesture, options);
    // A tap on Unmute enables listening after pointerup, during the button's click.
    window.addEventListener("click", gesture, { signal });
    document.addEventListener("visibilitychange", prepare, { signal });
    prepare();
    return () => { controller.abort(); bank.current = undefined; };
  }, [atTable, files, input.userId, needsGesture, player]);

  // Cut off queued impacts without losing the gesture grant when a new scene arrives.
  useLayoutEffect(player.silence, [input.scene?.id, input.files, player]);
  useLayoutEffect(() => {
    const { close } = player;
    if (!enabled) { close(); return; }
    document.addEventListener("visibilitychange", close);
    return () => { document.removeEventListener("visibilitychange", close); close(); };
  }, [enabled, input.userId, atTable, player]);

  function applySavedSettings(userId: string, preferences: UserPreferences["interfaceSounds"], savedToggleVersion: number) {
    if (latest.current.userId !== userId || toggleVersion.current !== savedToggleVersion) return;
    const next = preferences ?? defaultInterfaceSounds;
    latest.current.settings = next;
    overrideRef.current = undefined;
    setOverride((current) => current?.userId === userId ? undefined : current);
    if (!next.enabled) player.close();
  }
  function toggle() {
    const enabled = !latest.current.settings.enabled;
    const next = { ...latest.current.settings, enabled };
    const override = { userId: input.userId, enabled };
    toggleVersion.current += 1;
    latest.current.settings = next;
    overrideRef.current = override;
    setOverride(override);
    if (!enabled) player.close();
    input.onSettingsChange(next, {
      isCurrent: () => overrideRef.current === override,
      onSaved: () => {
        if (overrideRef.current !== override) return;
        overrideRef.current = undefined;
        setOverride((current) => current === override ? undefined : current);
      },
    });
  }
  const play = useRef((cue: InterfaceCue | readonly SoundLayer[], test = false) => {
    const current = latest.current;
    const device = current.readDevice?.().prefs ?? current;
    if (!audible(current.settings, device) || document.hidden || !window.AudioContext) return;
    const audio = test ? player.unlock() : undefined;
    if (!(test || interacted.current || navigator.userActivation?.hasBeenActive)) return;
    const buffer = device.files ? bank.current : undefined;
    const volume = current.settings.volume * device.masterVolume;
    if (typeof cue === "string") player.play(cue, volume, true, buffer);
    else player.layers(cue, volume, buffer);
    return audio;
  }).current;

  const { scene, userId, combat, combatant, actors, tokens } = input;
  // Keep following health even while muted, so unmuting cannot replay an old change.
  const ownHealth = useMemo(() => actors.reduce((total, actor) => {
    if (!userId || actor.ownerUserId !== userId || !tokens.some((token) => token.sceneId === scene?.id && token.actorId === actor.id)) return total;
    const health = actorHealth(actor);
    return health ? { ids: total.ids + "|" + actor.id, current: total.current + health.current } : total;
  }, { ids: "", current: 0 }), [actors, tokens, userId, scene?.id]);
  const scope = scene?.id + ":" + userId;
  const turn = interfaceTurnKey(combat, combatant);
  const previous = useRef<{ scope: string; turn?: string; pings: Set<string>; health: typeof ownHealth } | undefined>(undefined);
  useEffect(() => {
    const pings = scene?.annotations.filter((annotation) => annotation.kind === "ping") ?? [];
    const before = previous.current;
    previous.current = { scope, turn, pings: new Set(pings.map(({ id }) => id)), health: ownHealth };
    if (!before || before.scope !== scope) return;
    if (turn && turn !== before.turn && combatant) {
      const actor = actors.find(({ id }) => id === combatant.actorId);
      const token = tokens.find(({ id }) => id === combatant.tokenId);
      if (actor?.ownerUserId === userId || token?.ownerUserIds?.includes(userId)) play("turn");
    }
    if (pings.some(({ id, expiresAt }) => !before.pings.has(id) && (!expiresAt || Date.parse(expiresAt) > Date.now()))) play("ping");
    // Only your own characters, so nobody hears about hit points they cannot see.
    if (before.health.ids === ownHealth.ids && before.health.current !== ownHealth.current) play(ownHealth.current < before.health.current ? "hurt" : "healed");
  }, [scope, turn, combatant, scene?.annotations, actors, tokens, play, userId, ownHealth.ids, ownHealth.current]);
  return { settings, toggle, play, applySavedSettings, readToggleVersion: () => toggleVersion.current };
}
