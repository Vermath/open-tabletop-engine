import { tableSoundFromUrl, type TableSound } from "@open-tabletop/api-contracts/audio-cue";
import { apiAudioBlob } from "./api.js";
import type { SoundResource } from "./audio-player.js";
import type { DesiredAudioState } from "./audio-sync.js";
import { heroVoice } from "./hero-voices.js";
import { tableApiBase, tableMount } from "./table-path.js";

const apiBase = tableApiBase(import.meta.env.VITE_API_URL);
const instruments = new Map<TableSound, Blob>();

/** Only generated waveforms are cached. Campaign media is released with its voice. */
function synthesize(sound: TableSound, signal: AbortSignal): Promise<Blob> {
  const cached = instruments.get(sound);
  if (cached) return Promise.resolve(cached);
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./soundscape-worker.ts", import.meta.url), { type: "module" });
    function finish() {
      signal.removeEventListener("abort", cancel);
      worker.terminate();
    }
    function cancel() {
      finish();
      reject(new DOMException("Playback cancelled", "AbortError"));
    }
    signal.addEventListener("abort", cancel, { once: true });
    worker.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
      finish();
      const blob = new Blob([data], { type: "audio/wav" });
      instruments.set(sound, blob);
      if (instruments.size > 4) instruments.delete(instruments.keys().next().value!);
      resolve(blob);
    };
    worker.onerror = () => {
      finish();
      reject(new Error("This browser could not render the selected sound."));
    };
    worker.postMessage(sound);
  });
}

function temporary(blob: Blob): SoundResource {
  const url = URL.createObjectURL(blob);
  return { url, release: () => URL.revokeObjectURL(url) };
}

export async function loadSound(state: DesiredAudioState, signal: AbortSignal): Promise<SoundResource> {
  signal.throwIfAborted();
  if (heroVoice(state.sourceUrl)) return { url: tableMount + state.sourceUrl };
  const builtIn = tableSoundFromUrl(state.sourceUrl);
  if (builtIn) return temporary(await synthesize(builtIn, signal));
  const managed = /^\/api\/v1\/assets\/([\w.-]+)\/blob$/.exec(state.sourceUrl);
  if (managed && state.url === state.sourceUrl) return temporary(await apiAudioBlob(managed[1]!, signal));
  const url = state.url;
  if (url !== url.trim() || /[\\\u0000-\u001f\u007f]/.test(url)) throw new Error("Invalid audio path.");
  if (/^https?:\/\//i.test(url)) {
    const parsed = new URL(url);
    if (!parsed.username && !parsed.password) return { url };
  }
  if (/^\/[^/]/.test(url) && (managed || !url.startsWith("/api/"))) return { url: apiBase.replace(/\/+$/, "") + url };
  throw new Error("Choose a supported audio source.");
}
