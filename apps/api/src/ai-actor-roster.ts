/** Characters, monsters and their tokens, drafted onto a scene by the AI: with art, and standing somewhere sensible. */
import type { AiToolContext } from "@open-tabletop/ai-core";
import {
  type Actor, createTimestamped, type Item, type MapAsset, type ProposalChange, type Token, type TokenLayer,
} from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID, dnd5eSrdEncounterThreats, dnd5eSrdMonsterActorData } from "@open-tabletop/system-sdk";
import { codexAuthRequiredPayload } from "./ai-providers.js";
import { agentTokenDimensionFromRecord, rosterFallbackTokenCenter, tokenCoordinatesFromGridCenter } from "./ai-scene-drafts.js";
import { mapReadingForScene, sourceImageUrlForInternalAgent } from "./ai-tool-context.js";
import { isGeneratedImageAssetToolOutput, isToolErrorOutput, toolError, type ToolErrorOutput } from "./ai-tool-results.js";
import { enumStringFromRecord, recordFromRecord } from "./app-values.js";
import {
  imageAssetForCampaign, normalizeTokenArtReuseKey, reusableTokenArtAsset, rosterActorArtPrompt, tokenArtAssetTags,
} from "./asset-records.js";
import { createTemplateItems } from "./character-portability.js";
import { type Footprint, markPoint, settleFootprint } from "./map-reading.js";
import { booleanFromRecord, isRecord, numberFromRecord, stringFromRecord } from "./route-input.js";
import { cloneRecord } from "./stable-json.js";
import { characterTemplatesForSystem } from "./system-catalog.js";

function normalizeRosterActorLookup(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function findReusableRosterActor(context: AiToolContext, actorInput: Record<string, unknown>, input: { name: string; systemId: string; adversary: boolean }): Actor | ToolErrorOutput | undefined {
  const explicitActorId = stringFromRecord(actorInput, "actorId") ?? stringFromRecord(actorInput, "existingActorId");
  if (explicitActorId) {
    const actor = context.state.actors.find((item) => item.id === explicitActorId && item.campaignId === context.campaignId);
    return actor ?? toolError("not_found", { entity: "actor", id: explicitActorId });
  }
  if (input.adversary || booleanFromRecord(actorInput, "createNew") === true) return undefined;
  const requestedType = stringFromRecord(actorInput, "type");
  if (requestedType && !["character", "pc", "player"].includes(requestedType)) return undefined;
  const lookupName = normalizeRosterActorLookup(input.name);
  if (!lookupName) return undefined;
  return context.state.actors.filter((actor) => actor.campaignId === context.campaignId && actor.systemId === input.systemId && actor.type === "character").find((actor) => normalizeRosterActorLookup(actor.name) === lookupName);
}

export interface TokenArtRequest {
  actor: Actor;
  adversary: boolean;
  prompt: string;
  name: string;
  reuseKey?: string;
  quality?: string;
  outputFormat?: string;
  sourceImageUrl?: string;
  sourceImageMimeType?: string;
}

/** One picture for a creature. A picture that fails is tried once more, then reported, so it never costs the rest of the job. */
export async function paintTokenArt(context: AiToolContext, request: TokenArtRequest): Promise<{ asset: MapAsset } | { problem: string }> {
  let problem = "The image generator did not return a picture.";
  for (let attempt = 0; attempt < 2 && !context.signal?.aborted; attempt++) {
    try {
      const generated = await context.generateImageAsset({
        kind: "token", prompt: request.prompt, name: request.name, folder: request.adversary ? "tokens/adversaries" : "tokens/generated",
        tags: tokenArtAssetTags(request.actor, undefined, request.reuseKey), size: "1024x1024", quality: request.quality,
        outputFormat: request.outputFormat as "png" | "jpeg" | "webp" | undefined, sourceImageUrl: request.sourceImageUrl, sourceImageMimeType: request.sourceImageMimeType,
      });
      if (isGeneratedImageAssetToolOutput(generated)) return { asset: generated.asset };
      problem = isToolErrorOutput(generated) && typeof generated.message === "string" ? generated.message : problem;
    } catch (error) {
      // Without a sign-in nothing can be painted, and the person has to be told.
      if (codexAuthRequiredPayload(error)) throw error;
      problem = error instanceof Error ? error.message.slice(0, 300) : problem;
    }
  }
  return { problem };
}

interface RosterEntry {
  input: Record<string, unknown>;
  actor: Actor;
  reused: boolean;
  adversary: boolean;
  ref: string;
  ownerUserId: string;
  requestedOwnerUserId?: string;
  items: Item[];
  /** Everyone who shares a picture has the same key. */
  artKey?: string;
  art?: MapAsset;
}

export interface RosterDraft {
  title: string;
  summary: string;
  changes: ProposalChange[];
  sceneId: string;
  actorCount: number;
  reusedActorCount: number;
  tokenCount: number;
  itemCount: number;
  /** Names whose picture could not be made. */
  missingArt: string[];
  artProblem?: string;
  /** Tokens that would have stood on another creature, in water, over a drop or inside something solid. */
  movedToClearGround: string[];
}

export async function draftActorTokenRosterChanges(context: AiToolContext, request: Record<string, unknown>): Promise<RosterDraft | ToolErrorOutput> {
  const actorInputs = Array.isArray(request.actors) ? request.actors.filter(isRecord) : [];
  if (actorInputs.length === 0) return toolError("invalid_tool_input", { message: "actors must include at least one actor." });
  const sceneId = stringFromRecord(request, "sceneId");
  const targetScene = sceneId ? context.state.scenes.find((scene) => scene.id === sceneId && scene.campaignId === context.campaignId) : (context.state.scenes.find((scene) => scene.campaignId === context.campaignId && scene.active) ?? context.state.scenes.find((scene) => scene.campaignId === context.campaignId));
  if (!targetScene) return toolError("not_found", { entity: "scene", id: sceneId ?? "" });
  const campaign = context.state.campaigns.find((item) => item.id === context.campaignId);
  const title = stringFromRecord(request, "title") ?? "AI actor and token roster";
  const summary = stringFromRecord(request, "summary") ?? `Create ${actorInputs.length} actors and requested tokens.`;
  const generateArt = booleanFromRecord(request, "generateArt") ?? false;
  const sourceAssetId = stringFromRecord(request, "sourceAssetId");
  const sourceAsset = sourceAssetId ? imageAssetForCampaign(context, sourceAssetId) : undefined;
  if (sourceAssetId && !sourceAsset) return toolError("not_found", { entity: "asset", id: sourceAssetId });
  // A battle map that happens to be selected is no model for a creature's portrait.
  const reference = sourceAsset && !context.state.scenes.some((scene) => scene.campaignId === context.campaignId && scene.backgroundAssetId === sourceAsset.id) ? sourceAsset : undefined;
  const sourceImageUrl = reference ? await sourceImageUrlForInternalAgent(context, reference) : undefined;
  if (isToolErrorOutput(sourceImageUrl)) return sourceImageUrl;

  const roster: RosterEntry[] = [];
  for (const [index, actorInput] of actorInputs.entries()) {
    const systemId = stringFromRecord(actorInput, "systemId") ?? campaign?.defaultSystemId ?? "generic-fantasy";
    const name = stringFromRecord(actorInput, "name") ?? `AI Actor ${index + 1}`;
    const ref = stringFromRecord(actorInput, "ref") ?? `actor_${index + 1}`;
    const templateId = stringFromRecord(actorInput, "templateId");
    const threatId = stringFromRecord(actorInput, "threatId");
    const requestedOwnerUserId = stringFromRecord(actorInput, "ownerUserId");
    const ownerUserId = requestedOwnerUserId ?? context.userId;
    let adversary = Boolean(threatId) || stringFromRecord(actorInput, "type") === "monster" || stringFromRecord(actorInput, "type") === "adversary";
    let actor: Actor;
    let items: Item[] = [];
    const reusableActor = findReusableRosterActor(context, actorInput, { name, systemId, adversary });
    if (isToolErrorOutput(reusableActor)) return reusableActor;
    if (reusableActor) {
      actor = reusableActor;
      adversary = actor.type === "monster" || actor.type === "adversary";
    } else if (templateId) {
      const template = characterTemplatesForSystem(systemId).find((item) => item.id === templateId);
      if (!template) return toolError("not_found", { entity: "character_template", id: templateId, systemId });
      actor = createTimestamped("act", { campaignId: context.campaignId, systemId: template.systemId, ownerUserId, type: template.actorType, name, data: cloneRecord(template.data), permissions: {} }) satisfies Actor;
      items = createTemplateItems(context.campaignId, actor, template);
    } else if (threatId) {
      if (systemId !== DND_5E_SRD_SYSTEM_ID) return toolError("invalid_tool_input", { message: "threatId roster actors require dnd-5e-srd." });
      const threat = dnd5eSrdEncounterThreats().find((item) => item.id === threatId);
      if (!threat) return toolError("not_found", { entity: "encounter_threat", id: threatId });
      const data = dnd5eSrdMonsterActorData(threat.id);
      if (!data) return toolError("not_found", { entity: "monster_stat_block", id: threatId });
      adversary = true;
      actor = createTimestamped("act", { campaignId: context.campaignId, systemId, ownerUserId, type: "monster", name, data: cloneRecord(data), permissions: {} }) satisfies Actor;
    } else {
      const data = recordFromRecord(actorInput, "data") ? cloneRecord(recordFromRecord(actorInput, "data")!) : { level: 1, hp: { current: 8, max: 8 } };
      actor = createTimestamped("act", { campaignId: context.campaignId, systemId, ownerUserId, type: stringFromRecord(actorInput, "type") ?? "character", name, data, permissions: {} }) satisfies Actor;
    }
    const artKey = normalizeTokenArtReuseKey(stringFromRecord(actorInput, "reuseKey") ?? threatId ?? (adversary ? name.replace(/\s+\d+$/, "") : ref));
    const art = actor.imageAssetId ? context.state.assets.find((asset) => asset.id === actor.imageAssetId && asset.campaignId === context.campaignId) : undefined;
    roster.push({ input: actorInput, actor, reused: Boolean(reusableActor), adversary, ref, ownerUserId, requestedOwnerUserId, items, artKey, art: art ?? (artKey ? reusableTokenArtAsset(context, artKey) : undefined) });
  }

  // Each picture takes a while, so they are painted together: one for every creature that looks different.
  const paintings = new Map<string, { entry: RosterEntry; prompt: string }>();
  for (const [index, entry] of roster.entries()) {
    const prompt = stringFromRecord(entry.input, "artPrompt") ?? (generateArt ? rosterActorArtPrompt(entry.actor, entry.adversary) : undefined);
    const key = entry.artKey ?? `actor-${index}`;
    entry.artKey = key;
    if (!entry.art && prompt && !paintings.has(key)) paintings.set(key, { entry, prompt });
  }
  const [reading, painted] = await Promise.all([
    mapReadingForScene(context, targetScene),
    Promise.all([...paintings].map(async ([key, { entry, prompt }]) => [key, await paintTokenArt(context, {
      actor: entry.actor, adversary: entry.adversary, prompt, name: `${entry.actor.name.replace(/\s+\d+$/, "")} Token Art`, reuseKey: normalizeTokenArtReuseKey(key),
      quality: enumStringFromRecord(request, "artQuality", ["auto", "low", "medium", "high"]), outputFormat: enumStringFromRecord(request, "artOutputFormat", ["png", "jpeg", "webp"]),
      sourceImageUrl, sourceImageMimeType: reference?.mimeType,
    })] as const)),
  ]);
  if (context.signal?.aborted) return toolError("tool_cancelled", { message: "Agent turn stopped by the user." });
  const results = new Map(painted);
  const changes: ProposalChange[] = [];
  for (const [, result] of painted) if ("asset" in result) changes.push({ entity: "asset", action: "create", data: { ...result.asset } });

  const scene = context.state.scenes.find((item) => item.id === targetScene.id) ?? targetScene;
  const newActorIds = new Set(roster.map((entry) => entry.actor.id));
  const taken: Footprint[] = context.state.tokens.filter((token) => token.sceneId === scene.id && !(token.actorId && newActorIds.has(token.actorId)));
  const missingArt: string[] = [];
  const movedToClearGround: string[] = [];
  let artProblem: string | undefined;
  let tokenCount = 0;
  let itemCount = 0;
  for (const [index, entry] of roster.entries()) {
    const { actor, adversary, ref } = entry;
    const result = entry.art ? undefined : results.get(entry.artKey!);
    const art = entry.art ?? (result && "asset" in result ? result.asset : undefined);
    if (result && "problem" in result) {
      missingArt.push(actor.name);
      artProblem ??= result.problem;
    }
    if (entry.reused) {
      if (art && actor.imageAssetId !== art.id) changes.push({ entity: "actor", action: "update", id: actor.id, data: { imageAssetId: art.id } });
    } else {
      changes.push({ entity: "actor", action: "create", data: { ...actor, ...(art ? { imageAssetId: art.id } : {}), metadata: { source: "ai_roster", ref } } });
      for (const item of entry.items) {
        changes.push({ entity: "item", action: "create", data: { ...item } });
        itemCount += 1;
      }
    }

    const tokenInput = recordFromRecord(entry.input, "token") ?? (adversary ? {} : undefined);
    if (!tokenInput) continue;
    const disposition = (enumStringFromRecord(tokenInput, "disposition", ["friendly", "neutral", "hostile"]) ?? (adversary ? "hostile" : "friendly")) as Token["disposition"];
    const width = agentTokenDimensionFromRecord(tokenInput, "width", scene);
    const height = agentTokenDimensionFromRecord(tokenInput, "height", scene);
    const mark = disposition === "hostile" ? reading?.enemies : reading?.party;
    const fallback = mark ? markPoint(scene, mark) : rosterFallbackTokenCenter(scene, index, adversary);
    const column = numberFromRecord(tokenInput, "column", 0, scene.width);
    const row = numberFromRecord(tokenInput, "row", 0, scene.height);
    const cell = column !== undefined && row !== undefined ? markPoint(scene, { column: Math.floor(column), row: Math.floor(row) }) : undefined;
    const askedX = numberFromRecord(tokenInput, "centerX", 0, scene.width) ?? numberFromRecord(tokenInput, "x", 0, scene.width);
    const askedY = numberFromRecord(tokenInput, "centerY", 0, scene.height) ?? numberFromRecord(tokenInput, "y", 0, scene.height);
    const wanted = { ...tokenCoordinatesFromGridCenter(scene, width, height, cell?.x ?? askedX ?? fallback.x, cell?.y ?? askedY ?? fallback.y), width, height };
    const place = settleFootprint(scene, wanted, taken, reading, booleanFromRecord(tokenInput, "allowHazard") ?? false);
    taken.push(place);
    if ((place.x !== wanted.x || place.y !== wanted.y) && (cell || askedX !== undefined)) movedToClearGround.push(actor.name);
    tokenCount += 1;
    // Someone already on this map is moved, not given a second token.
    const standing = entry.reused ? context.state.tokens.find((token) => token.sceneId === scene.id && token.actorId === actor.id) : undefined;
    if (standing) {
      changes.push({ entity: "token", action: "update", id: standing.id, data: { x: place.x, y: place.y, ...(art && !standing.imageAssetId ? { imageAssetId: art.id } : {}) } });
      continue;
    }
    const token = createTimestamped("tok", { sceneId: scene.id, actorId: actor.id, name: stringFromRecord(tokenInput, "name") ?? actor.name, x: place.x, y: place.y, width, height, rotation: numberFromRecord(tokenInput, "rotation", 0, 360) ?? 0, layer: (enumStringFromRecord(tokenInput, "layer", ["map", "player", "gm"]) ?? "player") as TokenLayer, hidden: booleanFromRecord(tokenInput, "hidden") ?? false, locked: booleanFromRecord(tokenInput, "locked") ?? false, visionEnabled: booleanFromRecord(tokenInput, "visionEnabled") ?? true, visionRadius: numberFromRecord(tokenInput, "visionRadius", 0, 10000) ?? 160, disposition, imageAssetId: art?.id, ownerUserIds: adversary && !entry.requestedOwnerUserId ? [] : [entry.requestedOwnerUserId ?? actor.ownerUserId ?? entry.ownerUserId], notes: stringFromRecord(tokenInput, "notes"), conditions: [], auras: [], targetedByUserIds: [], metadata: { source: "ai_roster", actorRef: ref, role: adversary ? "adversary" : "party" } }) satisfies Token;
    changes.push({ entity: "token", action: "create", data: { ...token } });
  }

  return { title, summary, changes, sceneId: scene.id, actorCount: actorInputs.length, reusedActorCount: roster.filter((entry) => entry.reused).length, tokenCount, itemCount, missingArt, ...(artProblem ? { artProblem } : {}), movedToClearGround };
}
