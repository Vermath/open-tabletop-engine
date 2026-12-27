import type { AiProvider, AiProviderEvent, AiProviderModel, AiProviderRequest, AiReasoningEffort } from "@open-tabletop/ai-core";
import type { AiThread, Campaign } from "@open-tabletop/core";
import { CodexAppServerProvider, CodexAppServerWebSocketTransport, LoopbackCodexTransport } from "@open-tabletop/codex-app-server-provider";
import type { FastifyReply } from "fastify";
import { isRailwayRuntime, normalizedEnvValue, trimmedEnvValue } from "./app-values.js";
import { isRecord, stringFromRecord } from "./route-input.js";
import { envNumber } from "./runtime-settings.js";

export interface ImageAssetGenerationInput {
  kind: "map" | "token";
  prompt: string;
  name: string;
  size?: string;
  quality?: string;
  outputFormat?: "png" | "jpeg" | "webp";
  sourceImageUrl?: string;
  sourceImageMimeType?: string;
  campaignId: string;
  userId: string;
  signal?: AbortSignal;
  providerLoginAllowed?: boolean;
}

export interface GeneratedImageAsset {
  body: Buffer;
  mimeType: string;
  provider: string;
  model?: string;
  revisedPrompt?: string;
  sourcePrompt: string;
}

export interface ImageAssetGenerator {
  readonly id: string;
  readonly label: string;
  generate(input: ImageAssetGenerationInput): Promise<GeneratedImageAsset>;
}

export function configuredCodexTransport(): CodexAppServerWebSocketTransport {
  const providerTimeoutMs = aiProviderTimeoutMs();
  return new CodexAppServerWebSocketTransport({ url: trimmedEnvValue(process.env.OTTE_CODEX_APP_SERVER_URL), cwd: trimmedEnvValue(process.env.OTTE_CODEX_APP_SERVER_CWD), model: trimmedEnvValue(process.env.OTTE_CODEX_MODEL), modelProvider: trimmedEnvValue(process.env.OTTE_CODEX_MODEL_PROVIDER), reasoningEffort: agentReasoningEffort(), loginType: codexAppServerLoginType(), requestTimeoutMs: providerTimeoutMs, turnTimeoutMs: providerTimeoutMs === 0 ? 0 : Math.max(providerTimeoutMs, 180_000), autoStart: codexAppServerAutoStartEnabled(), codexCommand: trimmedEnvValue(process.env.OTTE_CODEX_APP_SERVER_COMMAND) });
}

export function createConfiguredAiProvider(): AiProvider {
  const configuredProvider = configuredAiProviderName();
  if (configuredProvider === "codex-loopback") {
    return new CodexAppServerProvider({ transport: new LoopbackCodexTransport(), approvalMode: "proposal", reasoningEffort: agentReasoningEffort() });
  }
  if (configuredProvider === "codex-app-server") {
    return new CodexAppServerProvider({ transport: configuredCodexTransport(), approvalMode: "proposal", reasoningEffort: agentReasoningEffort() });
  }
  if (configuredProvider === "openai" || configuredProvider === "openai-responses") {
    return new UnavailableAiProvider("Direct OpenAI API-key providers are disabled. Start `codex app-server --listen ws://127.0.0.1:4500`, authenticate Codex, and set OTTE_AI_PROVIDER=codex-app-server.");
  }
  if (configuredProvider === "disabled" || configuredProvider === "off" || configuredProvider === "none") {
    return new UnavailableAiProvider("AI provider is disabled. Start `codex app-server --listen ws://127.0.0.1:4500`, authenticate Codex, and use OTTE_AI_PROVIDER=codex-app-server or leave it unset.");
  }
  return new UnavailableAiProvider(`Unsupported OTTE_AI_PROVIDER "${configuredProvider}". OpenTabletop AI uses Codex app-server only; use OTTE_AI_PROVIDER=codex-app-server or leave it unset.`);
}

export function createConfiguredImageAssetGenerator(): ImageAssetGenerator {
  const explicitProvider = normalizedEnvValue(process.env.OTTE_AI_IMAGE_PROVIDER);
  const configuredProvider = explicitProvider ?? (isCodexAppServerProviderConfigured() ? "codex-app-server" : "disabled");
  if (configuredProvider === "codex-app-server") {
    const timeoutMs = aiImageProviderTimeoutMs();
    return new CodexAppServerImageAssetGenerator({ url: trimmedEnvValue(process.env.OTTE_CODEX_APP_SERVER_URL), cwd: trimmedEnvValue(process.env.OTTE_CODEX_APP_SERVER_CWD), model: trimmedEnvValue(process.env.OTTE_CODEX_IMAGE_MODEL) ?? trimmedEnvValue(process.env.OTTE_CODEX_MODEL), modelProvider: trimmedEnvValue(process.env.OTTE_CODEX_MODEL_PROVIDER), loginType: codexAppServerLoginType(), requestTimeoutMs: timeoutMs, turnTimeoutMs: timeoutMs, autoStart: codexAppServerAutoStartEnabled(), codexCommand: trimmedEnvValue(process.env.OTTE_CODEX_APP_SERVER_COMMAND) });
  }
  if (configuredProvider === "disabled" || configuredProvider === "off" || configuredProvider === "none") {
    return new UnavailableImageAssetGenerator("AI image generation is not configured. Start `codex app-server --listen ws://127.0.0.1:4500`, authenticate Codex, and set OTTE_AI_PROVIDER=codex-app-server.");
  }
  return new UnavailableImageAssetGenerator(`Unsupported OTTE_AI_IMAGE_PROVIDER "${configuredProvider}". OpenTabletop image generation uses Codex app-server only; use OTTE_AI_IMAGE_PROVIDER=codex-app-server or leave it unset with OTTE_AI_PROVIDER=codex-app-server.`);
}

export function configuredAiProviderName(): string {
  return normalizedEnvValue(process.env.OTTE_AI_PROVIDER) ?? "codex-app-server";
}

function isCodexAppServerProviderConfigured(): boolean {
  return configuredAiProviderName() === "codex-app-server";
}

function codexAppServerAutoStartEnabled(): boolean {
  const value = normalizedEnvValue(process.env.OTTE_CODEX_APP_SERVER_AUTOSTART);
  if (value !== undefined) return value !== "false" && value !== "0" && value !== "off" && value !== "no";
  return process.env.NODE_ENV !== "test" && process.env.VITEST !== "true";
}

/** OpenAI's browser link ends on this computer's own 127.0.0.1. Anyone signing in from elsewhere needs a code to type instead. */
export function codexAppServerLoginType(env: NodeJS.ProcessEnv = process.env): "chatgpt" | "chatgptDeviceCode" {
  const value = normalizedEnvValue(env.OTTE_CODEX_APP_SERVER_LOGIN_TYPE);
  if (value === "chatgptdevicecode" || value === "chatgpt-device-code" || value === "devicecode" || value === "device-code") return "chatgptDeviceCode";
  if (value === "chatgpt") return "chatgpt";
  const address = trimmedEnvValue(env.OTTE_PUBLIC_URL) ?? trimmedEnvValue(env.OTTE_WEB_ORIGIN);
  const host = address && URL.canParse(address) ? new URL(address).hostname : "localhost";
  return isRailwayRuntime() || !["localhost", "127.0.0.1", "[::1]"].includes(host) ? "chatgptDeviceCode" : "chatgpt";
}

class UnavailableAiProvider implements AiProvider {
  readonly id = "unavailable-ai-provider";
  readonly label = "Unavailable AI Provider";

  constructor(private readonly message: string) {}

  async *stream(_input: AiProviderRequest): AsyncIterable<AiProviderEvent> {
    throw new Error(this.message);
  }
}

interface CodexAppServerImageAssetGeneratorOptions {
  url?: string;
  cwd?: string;
  model?: string;
  modelProvider?: string;
  loginType?: "chatgpt" | "chatgptDeviceCode";
  requestTimeoutMs: number;
  turnTimeoutMs: number;
  autoStart?: boolean;
  codexCommand?: string;
}

class CodexAppServerImageAssetGenerator implements ImageAssetGenerator {
  readonly id = "codex-app-server-image";
  readonly label = "Codex App Server Image Generation";
  private readonly transport: CodexAppServerWebSocketTransport;

  constructor(private readonly options: CodexAppServerImageAssetGeneratorOptions) {
    this.transport = new CodexAppServerWebSocketTransport({ url: options.url, cwd: options.cwd, model: options.model, modelProvider: options.modelProvider, loginType: options.loginType, requestTimeoutMs: options.requestTimeoutMs, turnTimeoutMs: options.turnTimeoutMs, autoStart: options.autoStart, codexCommand: options.codexCommand });
  }

  async generate(input: ImageAssetGenerationInput): Promise<GeneratedImageAsset> {
    const image = await this.transport.generateImage({ prompt: imageGenerationPrompt(input), outputFormat: input.outputFormat ?? "png", sourceImages: input.sourceImageUrl ? [{ url: input.sourceImageUrl, mimeType: input.sourceImageMimeType }] : undefined, signal: input.signal, providerLoginAllowed: input.providerLoginAllowed === true, baseInstructions: "You generate raster map and token artwork for OpenTabletop Engine virtual tabletop campaigns.", developerInstructions: "Use Codex app-server image generation. If a source image is attached, use it as the visual reference for the requested edit or variant. Return an actual generated raster image result. Do not return SVG, HTML, markdown art, or a textual placeholder." });
    const body = Buffer.from(image.base64, "base64");
    return { body, mimeType: mimeTypeForGeneratedImage(body, input.outputFormat ?? "png"), provider: this.id, model: this.options.model, revisedPrompt: image.revisedPrompt, sourcePrompt: input.prompt };
  }
}

class UnavailableImageAssetGenerator implements ImageAssetGenerator {
  readonly id = "unavailable";
  readonly label = "Unavailable Image Asset Generator";

  constructor(private readonly message: string) {}

  async generate(_input: ImageAssetGenerationInput): Promise<GeneratedImageAsset> {
    throw new Error(this.message);
  }
}

function imageGenerationPrompt(input: ImageAssetGenerationInput): string {
  const subject = input.kind === "map" ? "top-down virtual tabletop battlemap" : "virtual tabletop token portrait";
  const constraints = input.kind === "map" ? "Create a clear playable map with readable terrain, tactical cover, and no embedded labels or UI." : "Create a centered token-ready character or creature image with a clean silhouette and no embedded text.";
  const format = input.outputFormat ?? "png";
  const size = input.size ? ` Requested size: ${input.size}.` : "";
  const quality = input.quality ? ` Requested quality: ${input.quality}.` : "";
  const source = input.sourceImageUrl ? " Use the attached source image as the visual reference and preserve useful composition, style, and identity unless the prompt asks to change them." : "";
  return `Generate one ${format.toUpperCase()} raster image for a ${subject}: ${input.prompt}\n${constraints}${size}${quality}${source} Do not include text, captions, watermarks, UI chrome, SVG markup, or placeholder art.`;
}

function mimeTypeForImageFormat(format: "png" | "jpeg" | "webp"): string {
  if (format === "jpeg") return "image/jpeg";
  if (format === "webp") return "image/webp";
  return "image/png";
}

function mimeTypeForGeneratedImage(body: Buffer, fallbackFormat: "png" | "jpeg" | "webp"): string {
  const rasterMimeType = rasterMimeTypeForGeneratedImage(body);
  if (rasterMimeType) return rasterMimeType;
  return mimeTypeForImageFormat(fallbackFormat);
}

export function rasterMimeTypeForGeneratedImage(body: Buffer): "image/png" | "image/jpeg" | "image/webp" | undefined {
  if (body.length >= 8 && body[0] === 0x89 && body[1] === 0x50 && body[2] === 0x4e && body[3] === 0x47) return "image/png";
  if (body.length >= 3 && body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff) return "image/jpeg";
  if (body.length >= 12 && body.subarray(0, 4).toString("ascii") === "RIFF" && body.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return undefined;
}

export function pngDataUrlBuffer(dataUrl: string | undefined): Buffer | undefined {
  if (!dataUrl?.startsWith("data:image/png;base64,")) return undefined;
  const body = Buffer.from(dataUrl.slice("data:image/png;base64,".length), "base64");
  if (body.length < 8 || body[0] !== 0x89 || body[1] !== 0x50 || body[2] !== 0x4e || body[3] !== 0x47) return undefined;
  return body;
}

export function apiBaseUrlForInternalAgent(): string {
  const configured = process.env.OTTE_PUBLIC_URL?.replace(/\/+$/, "");
  if (configured) return configured;
  return `http://127.0.0.1:${process.env.PORT ?? "4000"}`;
}

function aiProviderTimeoutMs(): number {
  const parsed = envNumber("OTTE_AI_PROVIDER_TIMEOUT_MS");
  if (parsed === undefined) return 15 * 60_000;
  return Math.max(0, Math.min(30 * 60_000, Math.floor(parsed)));
}

/** The model the operator fixed for this server. Without one, the provider picks its own latest default. */
export function serverAiModel(): string | undefined {
  return trimmedEnvValue(process.env.OTTE_AGENT_MODEL) ?? trimmedEnvValue(process.env.OTTE_CODEX_MODEL);
}

/** Share a short-lived model list across the host's panels. Resolve each campaign's choice on every read. */
export function createAiModelChoices(provider: AiProvider) {
  let recent: { at: number; models: Promise<AiProviderModel[]> } | undefined;
  return async (campaign: Pick<Campaign, "aiModel">) => {
    if (!recent || Date.now() - recent.at >= 60_000) {
      const request = { at: Date.now(), models: provider.listModels?.() ?? Promise.resolve([]) };
      recent = request;
      request.models.catch(() => { if (recent === request) recent = undefined; });
    }
    const models = await recent.models;
    const selected = models.find((model) => model.id === campaign.aiModel)?.id;
    return {
      models,
      selectedModel: campaign.aiModel ?? null,
      activeModel: selected ?? serverAiModel() ?? models.find((model) => model.isDefault)?.id ?? null,
    };
  };
}

/** A campaign's pick may have been retired since, so the provider checks it. An operator's setting goes through as written. */
export function aiModelForCampaign(campaign: Pick<Campaign, "aiModel"> | undefined): Pick<AiProviderRequest, "model" | "preferredModel"> {
  return campaign?.aiModel ? { preferredModel: campaign.aiModel } : { model: serverAiModel() };
}

export function agentReasoningEffort(value = process.env.OTTE_AGENT_REASONING_EFFORT): AiReasoningEffort {
  const normalized = value?.trim().toLowerCase();
  if (normalized === "none" || normalized === "minimal" || normalized === "low" || normalized === "medium" || normalized === "high" || normalized === "xhigh") return normalized;
  return "high";
}

function aiImageProviderTimeoutMs(): number {
  const parsed = envNumber("OTTE_AI_IMAGE_PROVIDER_TIMEOUT_MS");
  if (parsed === undefined) return 15 * 60_000;
  return Math.max(1, Math.min(30 * 60_000, Math.floor(parsed)));
}

export function aiProviderRetryAttempts(): number {
  const parsed = Number(process.env.OTTE_AI_PROVIDER_RETRY_ATTEMPTS);
  if (!Number.isFinite(parsed)) return 1;
  return Math.max(0, Math.min(3, Math.floor(parsed)));
}

export function codexAuthRequiredPayload(error: unknown): { type: "chatgpt" | "chatgptDeviceCode"; loginId?: string; authUrl?: string; verificationUrl?: string; userCode?: string } | undefined {
  if (!isRecord(error) || error.code !== "codex_auth_required" || !isRecord(error.login)) return undefined;
  const login = error.login;
  const type = login.type === "chatgptDeviceCode" ? "chatgptDeviceCode" : login.type === "chatgpt" ? "chatgpt" : undefined;
  if (!type) return undefined;
  return { type, loginId: stringFromRecord(login, "loginId"), authUrl: stringFromRecord(login, "authUrl"), verificationUrl: stringFromRecord(login, "verificationUrl"), userCode: stringFromRecord(login, "userCode") };
}

/** Sign-in problems get their own status, so every AI action can lead to the same sign-in screen. */
export function sendAiProviderFailure(reply: FastifyReply, error: unknown, thread: AiThread, events: AiProviderEvent[]): FastifyReply {
  const codexAuth = codexAuthRequiredPayload(error);
  return reply.code(codexAuth ? 428 : 502).send({ error: codexAuth ? "codex_auth_required" : "ai_provider_failed", message: thread.providerError, codexAuth, thread, events });
}

export function sendAiSignInRequired(reply: FastifyReply, error: unknown): FastifyReply {
  return reply.code(428).send({ error: "codex_auth_required", message: "Codex app-server ChatGPT sign-in is required.", codexAuth: codexAuthRequiredPayload(error) });
}
