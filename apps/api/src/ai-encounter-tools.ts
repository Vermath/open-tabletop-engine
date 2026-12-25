/** The agent's tools for whole encounters: building one, painting its creatures, and looking at the result. */
import type { AiToolContext } from "@open-tabletop/ai-core";
import {
  type Actor, createTimestamped, type Encounter, type MapAsset, type ProposalChange, type Scene, type Token,
} from "@open-tabletop/core";
import { paintTokenArt } from "./ai-actor-roster.js";
import { codexAuthRequiredPayload } from "./ai-providers.js";
import { createAiEncounterScene } from "./ai-scene-drafts.js";
import { mapReadingForScene, pictureOfScene } from "./ai-tool-context.js";
import { readOnlyToolStore } from "./ai-tool-outputs.js";
import { isGeneratedImageAssetToolOutput, isToolErrorOutput, type ProposalToolOutput, toolError, type ToolErrorOutput } from "./ai-tool-results.js";
import { enumStringFromRecord, stringArrayFromRecord } from "./app-values.js";
import { gridlessMapGenerationPrompt, normalizeTokenArtReuseKey, reusableTokenArtAsset } from "./asset-records.js";
import { dndCharacterIsApproved } from "./dnd-character-review.js";
import {
  castEncounter, draftedThreatId, encounterDesignPlan, encounterProposalChanges, encounterSceneSize, type EncounterRehearsal, monsterArtPrompt, readMonsters, rehearsalSummary, rehearseEncounter,
  parseStructuredEncounterDesign, settleTokens, withTokenArt,
} from "./encounter-design.js";
import { groundUnder, type MapReading, mapSquares } from "./map-reading.js";
import { tokenLayer } from "./request-patches.js";
import { booleanFromRecord, numberFromRecord, stringFromRecord } from "./route-input.js";
import { visibleTokensForUser } from "./scene-sight.js";

/** Paints one kind of creature in an encounter draft and puts the picture on all of them, also when the draft has just been applied. */
export async function paintDraftedCreature(context: AiToolContext, request: Record<string, unknown>, wanted: string | undefined, proposalId: string): Promise<ProposalToolOutput | ToolErrorOutput> {
  const proposal = context.state.proposals.find((item) => item.id === proposalId && item.campaignId === context.campaignId);
  if (!proposal) return toolError("not_found", { entity: "proposal", id: proposalId });
  const threatId = stringFromRecord(request, "threatId");
  const creatures = proposal.changesJson.filter((change) => threatId && draftedThreatId(change) === threatId).map((change) => change.data as unknown as Actor);
  if (!threatId || !creatures.length) return toolError("not_found", { entity: "encounter_threat", id: threatId ?? "" });
  const actorIds = new Set(creatures.map((actor) => actor.id));
  const reuseKey = normalizeTokenArtReuseKey(threatId);
  const known = booleanFromRecord(request, "reuseExisting") === false || !reuseKey ? undefined : reusableTokenArtAsset(context, reuseKey);
  const scene = proposal.changesJson.find((change) => change.entity === "scene" && change.action === "create")?.data;
  const prompt = wanted ?? monsterArtPrompt(creatures[0]!.systemId, threatId, [scene?.name, proposal.summary].filter(Boolean).join(". "));
  const kind = creatures[0]!.name.replace(/\s+\d+$/, "");
  const name = stringFromRecord(request, "name") ?? `${kind} token`;
  const painted = known ? { asset: known } : await paintTokenArt(context, {
    actor: creatures[0]!, adversary: true, prompt, name, reuseKey,
    quality: enumStringFromRecord(request, "quality", ["auto", "low", "medium", "high"]), outputFormat: enumStringFromRecord(request, "outputFormat", ["png", "jpeg", "webp"]),
  });
  if (!("asset" in painted)) return toolError("image_generation_failed", { message: painted.problem });
  const { asset } = painted;
  const created: ProposalChange[] = known ? [] : [{ entity: "asset", action: "create", data: { ...asset } }];
  const result = { assetId: asset.id, threatId, ...(known ? { reusedAssetId: known.id } : {}) };
  const revised = await context.reviseProposal?.({ proposalId, changes: (current) => [...created, ...withTokenArt(current, actorIds, asset.id)] });
  if (revised && !isToolErrorOutput(revised)) return { proposalId, title: proposal.title, changeCount: creatures.length, ...result };
  if (isToolErrorOutput(revised) && revised.error !== "proposal_not_pending") return revised;
  const changes: ProposalChange[] = [
    ...created,
    ...context.state.actors.filter((actor) => actorIds.has(actor.id)).map((actor) => ({ entity: "actor" as const, action: "update" as const, id: actor.id, data: { imageAssetId: asset.id } })),
    ...context.state.tokens.filter((token) => token.actorId && actorIds.has(token.actorId)).map((token) => ({ entity: "token" as const, action: "update" as const, id: token.id, data: { imageAssetId: asset.id } })),
  ];
  if (changes.length === created.length) return toolError("proposal_not_pending", { proposalId, message: "The draft is closed and its creatures are not on the table." });
  const title = `Generated token: ${name}`;
  return { proposalId: await context.createProposal({ title, summary: prompt, changes }), title, changeCount: changes.length, ...result };
}

async function paintMap(context: AiToolContext, prompt: string, name: string): Promise<{ asset: MapAsset; sourcePrompt: string } | { problem: string }> {
  let problem = "The image generator did not return a picture.";
  for (let attempt = 0; attempt < 2 && !context.signal?.aborted; attempt++) {
    try {
      const generated = await context.generateImageAsset({ kind: "map", prompt: gridlessMapGenerationPrompt(prompt), name, folder: "maps/generated", tags: ["ai", "generated", "map"], size: "1536x1024", quality: "medium", outputFormat: "png" });
      if (isGeneratedImageAssetToolOutput(generated)) return generated;
      problem = isToolErrorOutput(generated) && typeof generated.message === "string" ? generated.message : problem;
    } catch (error) {
      if (codexAuthRequiredPayload(error)) throw error;
      problem = error instanceof Error ? error.message.slice(0, 300) : problem;
    }
  }
  return { problem };
}

/** How a fight went, without saying which character fell. */
function simulationForModel({ simulation: { characters: _characters, ...rest } }: EncounterRehearsal) {
  return rest;
}

function encounterParty(context: AiToolContext, request: Record<string, unknown>) {
  const campaign = context.state.campaigns.find((item) => item.id === context.campaignId);
  const wanted = Array.isArray(request.partyActorIds) ? new Set(stringArrayFromRecord(request, "partyActorIds")) : undefined;
  return campaign ? context.state.actors.filter((actor) => actor.campaignId === campaign.id && (wanted ? wanted.has(actor.id) : actor.type === "character")
    && dndCharacterIsApproved(campaign, actor, context.state.items.filter((item) => item.actorId === actor.id))) : [];
}

/** Plays a line-up against the party without drafting anything, so that an agent can try a few before it settles on one. */
export function simulateEncounter(context: AiToolContext, request: Record<string, unknown>): Record<string, unknown> {
  const campaign = context.state.campaigns.find((item) => item.id === context.campaignId);
  if (!campaign) return { ...toolError("not_found", { entity: "campaign", id: context.campaignId }) };
  const difficulty = enumStringFromRecord(request, "difficulty", ["easy", "medium", "hard", "deadly"]) ?? "medium";
  const brief = { prompt: "", difficulty, systemId: campaign.defaultSystemId, party: encounterParty(context, request), items: context.state.items };
  const { monsters, unknown } = readMonsters(brief.systemId, request.monsters);
  if (unknown.length || !monsters.length) return { ...toolError("unknown_monsters", { unknown, message: "Name monsters by an id or name from read_compendium." }) };
  const rehearsal = rehearseEncounter(brief, monsters);
  if (!rehearsal) return { ...toolError("nothing_to_simulate", { message: "Simulated fights need at least one approved D&D character." }) };
  return {
    monsters, difficulty, verdict: rehearsal.verdict, simulation: simulationForModel(rehearsal), ...(rehearsal.fairMonsters ? { fairMonsters: rehearsal.fairMonsters } : {}),
    limits: "No map, conditions, reactions or concentration. Everyone starts at full health.",
  };
}

/** Scene, map, monsters, art, party and positions together, so one approval sets the table and one undo clears it. */
export async function draftWholeEncounter(context: AiToolContext, request: Record<string, unknown>): Promise<ProposalToolOutput | ToolErrorOutput> {
  const { campaignId, userId } = context;
  const campaign = context.state.campaigns.find((item) => item.id === campaignId);
  if (!campaign) return toolError("not_found", { entity: "campaign", id: campaignId });
  const systemId = campaign.defaultSystemId;
  const name = stringFromRecord(request, "name") ?? "AI Draft Encounter";
  const summary = stringFromRecord(request, "summary") ?? "AI drafted encounter.";
  const party = encounterParty(context, request);
  const brief = { prompt: `${name}. ${summary}`, difficulty: enumStringFromRecord(request, "difficulty", ["easy", "medium", "hard", "deadly"]) ?? "medium", sceneName: stringFromRecord(request, "sceneName"), systemId, party, items: context.state.items };
  const design = parseStructuredEncounterDesign(JSON.stringify({ ...request, name, summary, difficulty: brief.difficulty }), brief, true);
  const rehearsal = rehearseEncounter(brief, design.monsters);
  if (rehearsal?.verdict === "too_hard" && !booleanFromRecord(request, "exactMonsters")) return toolError("too_hard_for_party", {
    monsters: design.monsters, simulation: simulationForModel(rehearsal), ...(rehearsal.fairMonsters ? { fairMonsters: rehearsal.fairMonsters } : {}),
    message: `The fight was played out against this party and went too badly, so nothing was drafted. ${rehearsal.fairMonsters
      ? "Draft it again with fairMonsters or others that suit the story; simulate_encounter tries a line-up without drafting it. If the GM asked for exactly these monsters, repeat the call with exactMonsters."
      : "No fairer fight was found for a party this frail. Repeat the call with exactMonsters and the gentlest monsters that suit the story, and tell the GM how it went here."}`,
  });
  const partyActorIds = party.map((actor) => actor.id);
  const encounter = createTimestamped("enc", { campaignId, name, summary, tokenIds: [], difficulty: design.difficulty, systemId, partyActorIds, threats: design.monsters }) satisfies Encounter as Encounter;
  const suggested = encounterSceneSize(design);
  const width = numberFromRecord(request, "sceneWidth", 100, 10000) ?? suggested.width;
  const height = numberFromRecord(request, "sceneHeight", 100, 10000) ?? suggested.height;
  const gridSize = Math.min(numberFromRecord(request, "gridSize", 10, 200) ?? 50, width, height);
  const scene = createAiEncounterScene({ state: context.state, campaignId, encounterId: encounter.id, encounterName: name, summary, name: design.sceneName, width, height, gridSize });
  scene.metadata = { ...scene.metadata, objectives: design.objectives, partyActorIds };
  const cast = castEncounter({ campaignId, userId, systemId, scene, monsters: design.monsters, party });
  encounter.tokenIds = cast.tokens.filter((token) => token.disposition === "hostile").map((token) => token.id);
  let changes = encounterProposalChanges(encounter, scene, cast);
  const problems: string[] = [];
  const missingArt: string[] = [];

  const paint = booleanFromRecord(request, "generateArt") ?? false;
  const kinds = [...new Set(changes.flatMap((change) => draftedThreatId(change) ?? []))].map((threatId) => {
    const actors = cast.actors.filter((_, index) => draftedThreatId({ entity: "actor", action: "create", data: { ...cast.actors[index]! } }) === threatId);
    const reuseKey = normalizeTokenArtReuseKey(threatId);
    return { threatId, actors, reuseKey, known: reuseKey ? reusableTokenArtAsset(context, reuseKey) : undefined };
  });
  const [map, pictures] = await Promise.all([
    paint ? paintMap(context, design.mapPrompt, `${scene.name} map`.slice(0, 160)) : undefined,
    Promise.all(kinds.map(async ({ threatId, actors, reuseKey, known }) => known ? { asset: known } : paint
      ? paintTokenArt(context, { actor: actors[0]!, adversary: true, prompt: monsterArtPrompt(systemId, threatId, summary), name: `${actors[0]!.name.replace(/\s+\d+$/, "")} token`, reuseKey, quality: "medium", outputFormat: "png" })
      : undefined)),
  ]);
  if (context.signal?.aborted) return toolError("tool_cancelled", { message: "Agent turn stopped by the user." });
  const assets: MapAsset[] = [];
  for (const [index, picture] of pictures.entries()) {
    const { actors, known } = kinds[index]!;
    if (picture && "asset" in picture) {
      changes = withTokenArt(changes, new Set(actors.map((actor) => actor.id)), picture.asset.id);
      if (!known) assets.push(picture.asset);
    } else if (picture) {
      missingArt.push(actors[0]!.name.replace(/\s+\d+$/, ""));
      problems.push(`No picture of ${missingArt.at(-1)}: ${picture.problem}`);
    }
  }
  let reading: MapReading | undefined;
  if (map && "asset" in map) {
    assets.push(map.asset);
    reading = await mapReadingForScene(context, scene, map.asset);
    const settled = new Map(reading ? settleTokens(scene, cast.tokens, reading).map((token) => [token.id, token]) : []);
    changes = changes.map((change) => {
      const token = change.entity === "token" ? settled.get(String(change.data.id)) : undefined;
      if (token) return { ...change, data: { ...change.data, x: token.x, y: token.y } };
      return change.entity === "scene" ? { ...change, data: { ...change.data, backgroundAssetId: map.asset.id, metadata: { ...scene.metadata, generatedBackgroundAssetId: map.asset.id, generatedBackgroundPrompt: map.sourcePrompt, generatedBackgroundAppliedToSceneId: scene.id, ...(reading ? { mapReading: reading } : {}) } } } : change;
    });
  } else if (map) problems.push(`No map: ${map.problem}`);
  changes = [...assets.map((asset): ProposalChange => ({ entity: "asset", action: "create", data: { ...asset } })), ...changes];

  const title = `Encounter: ${name}`;
  const proposalId = await context.createProposal({ title, summary: `${summary} Includes new scene: ${scene.name}.${rehearsal ? ` ${rehearsalSummary(rehearsal)}` : ""}`, changes });
  const plan = encounterDesignPlan(systemId, party, design.monsters);
  return {
    proposalId, title, changeCount: changes.length, encounterId: encounter.id, sceneId: scene.id, sceneName: scene.name,
    monsters: kinds.map(({ threatId, actors }) => ({ threatId, count: actors.length })), partyTokenCount: cast.tokens.filter((token) => token.disposition === "friendly").length,
    difficulty: plan?.difficulty ?? design.difficulty, ...(rehearsal ? { simulation: simulationForModel(rehearsal), verdict: rehearsal.verdict } : {}), mapPainted: Boolean(map && "asset" in map), placedOnClearGround: Boolean(reading),
    ...(missingArt.length ? { missingArt } : {}), ...(problems.length ? { problems } : {}),
  };
}

export interface BoardCheck {
  withoutArt: Token[];
  badlyPlaced: Array<{ token: Token; ground: "hazard" | "solid" }>;
}

/** What is plainly unfinished about a set of tokens: a creature of the GM's without a picture, or anyone without a floor. */
export function checkBoard(state: AiToolContext["state"], scene: Scene, tokens: Token[], reading: MapReading | undefined): BoardCheck {
  const actors = new Map(state.actors.map((actor) => [actor.id, actor]));
  return {
    withoutArt: tokens.filter((token) => {
      const actor = token.actorId ? actors.get(token.actorId) : undefined;
      // How a character looks is up to its player.
      return !token.imageAssetId && !actor?.imageAssetId && actor?.type !== "character";
    }),
    badlyPlaced: reading ? tokens.flatMap((token) => {
      const ground = groundUnder(scene, reading, token);
      return ground === "clear" ? [] : [{ token, ground }];
    }) : [],
  };
}

export async function lookAtScene(context: AiToolContext, scene: Scene): Promise<Record<string, unknown>> {
  const onScene = context.state.tokens.filter((token) => token.sceneId === scene.id && tokenLayer(token) !== "map");
  const tokens = visibleTokensForUser(readOnlyToolStore(context), context.userId, context.campaignId, onScene).slice(0, 99);
  const [picture, reading] = await Promise.all([pictureOfScene(context, scene, tokens), mapReadingForScene(context, scene)]);
  const squares = mapSquares(scene);
  // Resolve art only for visible tokens without a picture. Keep the first matching actor, as find did.
  const needed = new Set(tokens.filter((token) => token.imageAssetId == null && token.actorId !== undefined).map((token) => token.actorId));
  const actorArt = new Map<string, string | undefined>();
  if (needed.size) for (const actor of context.state.actors) {
    if (needed.delete(actor.id)) actorArt.set(actor.id, actor.imageAssetId);
    if (!needed.size) break;
  }
  return {
    ...picture,
    sceneId: scene.id, sceneName: scene.name, hasMap: Boolean(scene.backgroundAssetId), columns: squares.columns, rows: squares.rows,
    ...(squares.step > 1 ? { note: `Each numbered square is ${squares.step} by ${squares.step} grid cells.` } : {}),
    tokens: tokens.map((token, index) => ({
      ring: index + 1, tokenId: token.id, name: token.name, disposition: token.disposition, hidden: token.hidden,
      column: Math.floor((token.x + token.width / 2 - squares.x) / squares.size), row: Math.floor((token.y + token.height / 2 - squares.y) / squares.size),
      hasArt: Boolean(token.imageAssetId ?? (token.actorId !== undefined && actorArt.get(token.actorId))), ...(reading ? { standsOn: groundWords[groundUnder(scene, reading, token)] } : {}),
    })),
    ...(reading ? { mapSquares: reading.rows, mapLegend: '"." can be stood on, "~" is water, a drop or fire, "#" is solid' } : {}),
  };
}

export const groundWords = { clear: "solid ground", hazard: "water, a drop or fire", solid: "something solid" } as const;
