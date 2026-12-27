import type { AiProvider, AiProviderRequest } from "@open-tabletop/ai-core";
import { CodexAppServerAuthRequiredError } from "@open-tabletop/codex-app-server-provider";
import { designSound } from "./ai-audio-render.js";
import { configuredAiProviderName, configuredCodexTransport } from "./ai-providers.js";
import { trimmedEnvValue } from "./app-values.js";

export type AudioRenderer = "synth" | "codex-sound";
export interface AudioRequest {
  renderer: AudioRenderer;
  kind: "sfx" | "ambient";
  prompt: string;
  name: string;
  seconds: number;
}

function soundServer() {
  const server = trimmedEnvValue(process.env.OTTE_CODEX_SOUND_MCP_SERVER);
  const tool = trimmedEnvValue(process.env.OTTE_CODEX_SOUND_MCP_TOOL) ?? "generate_audio";
  if (server && configuredAiProviderName() === "codex-app-server" && /^(?:[a-zA-Z0-9_-]+_)?generate_audio$/.test(tool)) return { server, tool };
}

/** The host’s configured server and tool names never leave the host. */
export function audioOptions() {
  return { codexSound: Boolean(soundServer()) };
}

/** Accept small uncompressed WAVs only. A successful MCP reply alone is not an audio asset. */
export function isPlayableWave(bytes: Buffer): boolean {
  if (bytes.length < 44 || bytes.toString("latin1", 0, 4) !== "RIFF" || bytes.toString("latin1", 8, 12) !== "WAVE") return false;
  let block = 0, bytesPerSecond = 0;
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const kind = bytes.toString("latin1", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    offset += 8;
    if (kind === "data") {
      const length = size === 0xffffffff ? bytes.length - offset : size;
      return block > 0 && length % block === 0 && offset + length <= bytes.length
        && length >= .5 * bytesPerSecond && length <= 30 * bytesPerSecond;
    }
    if (offset + size > bytes.length) return false;
    if (kind === "fmt ") {
      if (size < 16) return false;
      const format = bytes.readUInt16LE(offset), channels = bytes.readUInt16LE(offset + 2);
      const rate = bytes.readUInt32LE(offset + 4), depth = bytes.readUInt16LE(offset + 14);
      if (channels < 1 || channels > 2 || rate < 8000 || rate > 96000) return false;
      if (!(format === 1 && [8, 16, 24, 32].includes(depth)) && !(format === 3 && depth === 32)) return false;
      block = channels * depth / 8;
      bytesPerSecond = rate * block;
      if (bytes.readUInt16LE(offset + 12) !== block || bytes.readUInt32LE(offset + 8) !== bytesPerSecond) return false;
    }
    offset += size + (size % 2);
  }
  return false;
}

export async function renderAudio(input: AudioRequest, runtime: {
  provider: AiProvider; campaignId: string; signal?: AbortSignal; providerLoginAllowed: boolean;
  model: Pick<AiProviderRequest, "model" | "preferredModel">; maxBytes: number;
}): Promise<Buffer> {
  const timeout = AbortSignal.timeout(180_000);
  const signal = runtime.signal ? AbortSignal.any([runtime.signal, timeout]) : timeout;
  signal.throwIfAborted();
  const maxBytes = Math.min(runtime.maxBytes, 8 * 1024 * 1024);
  if (input.renderer === "codex-sound") {
    const config = soundServer();
    if (!config) throw new Error("The host has not configured a Codex Sound tool.");
    try {
      const sound = await configuredCodexTransport().generateSound({
        ...config, seconds: input.seconds, maxBytes, signal, providerLoginAllowed: runtime.providerLoginAllowed,
        description: (input.kind === "ambient" ? "Seamlessly looping ambience. " : "One sound effect. ") + input.prompt,
      });
      return Buffer.from(sound.base64, "base64");
    } catch (error) {
      if (error instanceof CodexAppServerAuthRequiredError) throw error;
      throw new Error("Codex Sound could not return a WAV. Check the configured MCP tool and WAV resource support.");
    }
  }
  return designSound(runtime.provider, {
    ...runtime, seconds: input.seconds, prompt: input.prompt, loop: input.kind === "ambient", signal,
  });
}
