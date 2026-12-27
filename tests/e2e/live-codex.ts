// Opt in to one real model turn. Use an empty directory, a fixed prompt and
// an in-memory WAV. Never ask for a key, start a login or open a real game.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isPlayableWave, renderAudio } from "../../apps/api/src/ai-audio-provider.js";
import { CodexAppServerProvider, CodexAppServerWebSocketTransport } from "../../packages/codex-app-server-provider/src/index.js";

const cwd = await mkdtemp(join(tmpdir(), "otte-subscription-"));
const signal = AbortSignal.timeout(180_000);
let step = "connecting to the local Codex app-server";
try {
  const url = process.env.OTTE_CODEX_APP_SERVER_URL?.trim() || "ws://127.0.0.1:4500";
  if (!/^ws:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d{1,5}\/?$/.test(url)) {
    throw new Error("Loopback required");
  }
  const transport = new CodexAppServerWebSocketTransport({
    url: url.replace("localhost", "127.0.0.1"), cwd, requireChatGpt: true, modelProvider: "openai",
  });
  const provider = new CodexAppServerProvider({ transport });
  const models = await provider.listModels(signal);
  step = "selecting an available model";
  const preferred = process.env.OTTE_CODEX_MODEL?.trim();
  const model = preferred ? models.find(m => m.id === preferred)
    : models.find(m => /\bastra\b/i.test(m.id)) ?? models.find(m => m.isDefault);
  if (!model) throw new Error("Model unavailable");
  step = "checking the ChatGPT session and requesting one sound design";
  const clip = await renderAudio({
    kind: "sfx", name: "Alarm", renderer: "synth", seconds: 2,
    prompt: "One bronze alarm bell strike with a metallic tail and two early reflections in a stone room.",
  }, {
    provider, model: { model: model.id }, campaignId: "test-bell", maxBytes: 1024 * 1024,
    providerLoginAllowed: false, signal,
  });
  step = "checking the rendered WAV";
  if (!isPlayableWave(clip) || clip.length !== 192044 || clip.readUInt16LE(22) !== 2 ||
      clip.readUInt32LE(24) !== 24000 || !clip.subarray(44).some(byte => byte !== 0)) {
    throw new Error("Unexpected audio");
  }
  console.log("Live ChatGPT turn succeeded with %s. Rendered a non-silent two-second stereo 24 kHz WAV.", model.id);
} catch {
  console.error("Subscription check failed while %s. Verify codex login status, the listener and the selected model.", step);
  process.exitCode = 1;
} finally {
  await rm(cwd, { recursive: true, force: true });
}
