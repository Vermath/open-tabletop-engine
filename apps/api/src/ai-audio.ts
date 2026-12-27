import type { AiToolContext, AiToolDefinition } from "@open-tabletop/ai-core";
import { createTimestamped, type MapAsset } from "@open-tabletop/core";
import { type AudioRenderer, type AudioRequest, isPlayableWave, renderAudio } from "./ai-audio-provider.js";
import { aiModelForCampaign } from "./ai-providers.js";
import { installationAiPolicy, resolveEffectiveAiPolicy, validateAiContextScopes } from "./ai-safety.js";
import type { AiToolRuntime } from "./ai-tool-context.js";
import { isToolErrorOutput, toolError, type ToolErrorOutput } from "./ai-tool-results.js";
import { checksumForBuffer } from "./archive-operations.js";
import { assetQuotaExceeded, defaultAssetLifecycle, scanUploadedAsset } from "./asset-operations.js";
import { registerAiGeneratedAssetForRollback } from "./asset-records.js";
import { isServerAdminUser } from "./request-access.js";
import { isRecord, stringFromRecord } from "./route-input.js";
import type { StateStore } from "./store.js";

export interface AudioToolContext {
  generateAudioAsset?(input: AudioRequest): Promise<MapAsset | ToolErrorOutput>;
}

/** Only a direct Studio request can choose a configured external service. Agent tools never accept provider IDs. */
export function audioAssetTool(renderer: AudioRenderer = "synth"): AiToolDefinition {
  return {
    name: "generate_audio_asset",
    description: "Design an original one-shot sound effect or looping ambience and save a playable WAV for Soundboard → Tracks. No speech, music or playback. Use an acoustic description, e.g. a heavy iron bell struck once, long decaying metallic echoes.",
    requiredPermissions: ["ai.use", "ai.proposeChanges", "scene.create"],
    parameters: {
      type: "object", required: ["prompt"], additionalProperties: false,
      properties: {
        prompt: { type: "string", description: "Only the requested sound, up to 1000 characters." },
        name: { type: "string", description: "Short label in the campaign's audio library." },
        kind: { type: "string", enum: ["sfx", "ambient"] },
        durationSeconds: { type: "number", description: "Effect or ambience duration, from 0.5 to 30 seconds." },
      },
    },
    async execute(input: unknown, context: AiToolContext) {
      const request = isRecord(input) ? input : {};
      const prompt = stringFromRecord(request, "prompt")?.trim();
      if (!prompt || prompt.length > 1000) return toolError("invalid_tool_input", { message: "Describe a sound in 1 to 1000 characters." });
      const kind = request.kind ?? "sfx";
      if (kind !== "sfx" && kind !== "ambient") return toolError("invalid_tool_input", { message: "Choose a sound effect or looping ambience." });
      const seconds = request.durationSeconds ?? (kind === "ambient" ? 12 : 3);
      if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < .5 || seconds > 30) {
        return toolError("invalid_tool_input", { message: "Choose a duration from 0.5 to 30 seconds." });
      }
      const name = (stringFromRecord(request, "name")?.trim() || prompt.replace(/\s+/g, " ").slice(0, 58)).slice(0, 120);
      const { generateAudioAsset } = context as AiToolContext & AudioToolContext;
      if (!generateAudioAsset) return toolError("tool_failed", { message: "Audio generation is unavailable." });
      const asset = await generateAudioAsset({ name, prompt, kind, seconds: Math.round(seconds * 10) / 10, renderer });
      if (isToolErrorOutput(asset)) return asset;
      const title = `Generated sound: ${asset.name}`;
      const summary = kind === "ambient" ? "Looping ambience for the soundboard." : "One-shot sound effect for the soundboard.";
      const proposalId = await context.createProposal({ title, summary, changes: [{ entity: "asset", action: "create", data: { ...asset } }] });
      return { proposalId, title, changeCount: 1, assetId: asset.id, provider: renderer };
    },
  };
}

export async function generateAudioAsset(store: StateStore, runtime: AiToolRuntime, context: AiToolContext, input: AudioRequest): Promise<MapAsset | ToolErrorOutput> {
  const { campaignId, userId, signal } = context;
  const provider = runtime.aiProvider;
  if (!provider || provider.id === "unavailable-ai-provider" || provider.id === "local-echo") {
    return toolError("tool_failed", { message: "Enable the AI provider to generate audio." });
  }
  // Direct MCP tool calls do not go through the Studio or Agent route guards.
  const campaign = store.state.campaigns.find((item) => item.id === campaignId);
  if (!campaign) return toolError("not_found", { message: "Campaign not found." });
  const policy = resolveEffectiveAiPolicy(campaign, installationAiPolicy(store.state));
  const decision = validateAiContextScopes(policy.contextScopes, policy);
  if (!decision.ok) return toolError(decision.code, { message: decision.message });
  const body = await renderAudio(input, {
    provider, campaignId, maxBytes: runtime.maxAssetBytes, signal, providerLoginAllowed: isServerAdminUser(store, userId),
    model: aiModelForCampaign(campaign),
  });
  signal?.throwIfAborted();
  if (body.length > runtime.maxAssetBytes) return toolError("asset_too_large", { message: "The generated sound exceeds the upload limit." });
  if (!isPlayableWave(body)) return toolError("tool_failed", { message: "The audio service did not return playable WAV audio." });
  const mimeType = "audio/wav";
  const scan = await scanUploadedAsset(body, mimeType, "sound.wav", { externalTransport: runtime.assetScannerTransport });
  if (scan.blocked) return toolError("asset_security_blocked", { message: "The asset scanner blocked this audio." });
  signal?.throwIfAborted();
  const quota = assetQuotaExceeded(store, campaignId, body.length);
  if (quota) return toolError(quota.error, { message: quota.message });
  const asset: MapAsset = createTimestamped("asset", {
    campaignId, name: input.name, url: "", mimeType, sizeBytes: body.length, checksum: checksumForBuffer(body),
    folder: "audio/generated", tags: ["ai", "generated", "audio", input.kind, input.renderer],
    security: scan.security, lifecycle: defaultAssetLifecycle(),
  });
  registerAiGeneratedAssetForRollback(asset, async () => { await runtime.assetStorage.delete(asset); });
  asset.storage = await runtime.assetStorage.put(asset, body);
  signal?.throwIfAborted();
  asset.url = `/api/v1/assets/${asset.id}/blob`;
  return asset;
}
