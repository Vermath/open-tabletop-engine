import { type AudioCueCommand, type AudioCueResult, tableSoundFromUrl } from "@open-tabletop/api-contracts";
import { createEvent, createTimestamped, isSceneWeather, nowIso, type AudioTrack, type AudioTrackKind, type Scene } from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import { normalizeAudioTrackUrl, planAudioCue, soundSourceAvailable } from "./audio-cue-plan.js";
import { canAccessPreparedScenes } from "./campaign-record-access.js";
import type { CampaignRouteDependencies, CurrentUserId } from "./campaign-route-types.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { opaqueHeaderText } from "./route-input.js";
import { appendServerAuditLog } from "./server-audit.js";
import { canManageSceneMix, sceneMixAvailable, sceneMixUsesTrack, mixSourceError } from "./scene-mix.js";
import { matchesPhaseMix, phaseChange } from "./scene-phases.js";

interface AudioRoutes extends CampaignRouteDependencies {
  currentUserId: CurrentUserId;
  captureSceneEditSnapshot(scene: Scene, userId: string, kind: string, nextFog?: Scene["fog"]): void;
  activateScene(scene: Scene, userId: string, at: string): void;
}

function normalizeAudioTrackKind(value: unknown): AudioTrackKind {
  return value === "music" || value === "ambient" || value === "sfx" ? value : "ambient";
}

function normalizeAudioVolume(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0.8;
  return Math.max(0, Math.min(1, value));
}

export function registerAudioRoutes(app: FastifyInstance, dependencies: AudioRoutes) {
  const { store, broadcast, requireCampaignPermission, currentUserId } = dependencies;

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/audio", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.read");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    return store.state.audioTracks.filter((track) => track.campaignId === request.params.campaignId && (canAccessPreparedScenes(store, userId, request.params.campaignId) || track.playing));
  });

  app.post<{ Params: { campaignId: string }; Body: Partial<AudioTrack> }>("/api/v1/campaigns/:campaignId/audio", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "scene.update");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Audio track creation requires an Idempotency-Key header");
    const userId = currentUserId(store, request.headers)!;
    const name = typeof request.body.name === "string" ? request.body.name.trim() : "";
    if (!name) return badRequest(reply, "Audio track name is required");
    const url = normalizeAudioTrackUrl(request.body.url);
    if (!url || !soundSourceAvailable(url, request.params.campaignId, store.state.assets)) {
      return badRequest(reply, "Use a campaign audio upload, a relative file path or an HTTP(S) audio link.");
    }
    const track = createTimestamped("aud", { campaignId: request.params.campaignId, createdBy: userId, name: name.slice(0, 120), url, kind: normalizeAudioTrackKind(request.body.kind), loop: request.body.loop ?? true, playing: false, volume: normalizeAudioVolume(request.body.volume) }) satisfies AudioTrack;
    store.state.audioTracks.push(track);
    store.save();
    broadcast(createEvent({ campaignId: track.campaignId, type: "audio.updated", actorUserId: userId, targetId: track.id, payload: track }));
    return track;
  });

  app.post<{ Params: { campaignId: string }; Body: AudioCueCommand }>("/api/v1/campaigns/:campaignId/audio/cue", async (request, reply) => {
    const { campaignId } = request.params;
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "scene.update");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Playing a cue requires an Idempotency-Key header.");
    const userId = currentUserId(store, request.headers)!;
    const command = request.body;
    const mapSound = command.layers.some((layer) => "sound" in layer && layer.sound === "map");
    if (mapSound) {
      const publish = requireCampaignPermission(store, reply, request.headers, campaignId, "token.reveal");
      if (publish !== true) return publish;
    }
    const change = command.scene;
    const target = change && store.state.scenes.find((scene) => scene.id === change.sceneId && scene.campaignId === campaignId);
    const active = store.state.scenes.find((scene) => scene.campaignId === campaignId && scene.active);
    let phaseUpdate: ReturnType<typeof phaseChange>;
    if (change) {
      if (change.phaseId !== undefined) {
        if (!canManageSceneMix(store, userId, campaignId)) return forbidden(reply, "Only a GM can play a scene phase.");
        if (command.mode !== "mix" || change.activate || change.weather !== undefined) {
          return badRequest(reply, "Play a saved phase on the live map without overriding the weather.");
        }
      }
      if (change.activate) {
        const activation = requireCampaignPermission(store, reply, request.headers, campaignId, "scene.activate");
        if (activation !== true) return activation;
      }
      if (!target) return notFound(reply, "Scene not found.");
      if (change.expectedActiveSceneId !== (active?.id ?? null) || (!change.activate && !target.active)) {
        return conflict(reply, "The live scene changed. Review the destination before playing this cue.");
      }
      const revision = requireExpectedRevision(reply, {
        resourceType: "scene", resourceId: target.id, currentUpdatedAt: target.updatedAt,
        expectedUpdatedAt: change.expectedUpdatedAt, current: { id: target.id, updatedAt: target.updatedAt }, label: "Scene",
      });
      if (revision !== true) return revision;
      if (change.phaseId !== undefined) {
        const phase = target.scenePhases?.find((preset) => preset.id === change.phaseId);
        if (!phase || !matchesPhaseMix(phase, command.layers)) return conflict(reply, "Review the saved phase and its mix before playing.");
        if (!sceneMixAvailable(store, campaignId, phase.mix)) return conflict(reply, mixSourceError);
        phaseUpdate = phaseChange(target, phase, store.state.tokens);
      }
      if (mapSound && !target.soundZones?.some((zone) => zone.volume > 0)) return badRequest(reply, "Place a sound with nonzero volume on this map first.");
      if (change.weather != null && !isSceneWeather(change.weather)) return badRequest(reply, "Choose a supported weather effect and intensity from 1 to 100.");
    }
    const plan = planAudioCue(command, campaignId, userId, store.state.audioTracks, store.state.assets);
    if ("error" in plan) return plan.status === 409 ? conflict(reply, plan.error) : badRequest(reply, plan.error);

    const activated = Boolean(target && change?.activate && !target.active);
    const weather = phaseUpdate ? phaseUpdate.weather ?? null : change?.weather;
    const weatherChanged = weather !== undefined && (weather?.kind !== target?.weather?.kind || weather?.intensity !== target?.weather?.intensity);
    const sceneChanged = activated || weatherChanged || !!phaseUpdate;
    const result: AudioCueResult = { playing: plan.playing, activated, weatherChanged };
    if (!sceneChanged && !plan.changes.length) return result;

    // All selectors and revisions have been checked. Publish one durable change,
    // then reuse the regular scene and audio projections for each audience.
    if (target && sceneChanged) {
      const at = nextRevisionTimestamp(target.updatedAt, active?.updatedAt ?? target.updatedAt);
      if (phaseUpdate) {
        dependencies.captureSceneEditSnapshot(target, userId, "scene.update", phaseUpdate.fog);
        Object.assign(target, phaseUpdate);
      } else if (weatherChanged) {
        dependencies.captureSceneEditSnapshot(target, userId, "scene.weather");
        target.weather = change?.weather ?? undefined;
      }
      if (activated) dependencies.activateScene(target, userId, at);
      else target.updatedAt = at;
    }
    const updates = new Map(plan.changes.map((track) => [track.id, track]));
    store.state.audioTracks = store.state.audioTracks.map((previous) => {
      const update = previous.campaignId === campaignId && updates.get(previous.id);
      if (!update) return previous;
      updates.delete(previous.id);
      return update;
    });
    store.state.audioTracks.push(...updates.values());
    appendServerAuditLog(store, userId, { campaignId, action: "audio.cue", targetType: "campaign", targetId: campaignId, after: result });
    store.save();
    if (target && sceneChanged) {
      broadcast(createEvent({ campaignId, actorUserId: userId, targetId: target.id, type: activated ? "scene.activated" : "scene.updated", payload: target }));
    }
    for (const track of plan.changes) {
      broadcast(createEvent({ campaignId, actorUserId: userId, targetId: track.id, type: "audio.updated", payload: track }));
    }
    return result;
  });

  app.patch<{ Params: { trackId: string }; Body: Partial<AudioTrack> }>("/api/v1/audio/:trackId", async (request, reply) => {
    const track = store.state.audioTracks.find((item) => item.id === request.params.trackId);
    if (!track) return notFound(reply, "Audio track not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, track.campaignId, "scene.update");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    if (tableSoundFromUrl(track.url) === "map") {
      const publish = requireCampaignPermission(store, reply, request.headers, track.campaignId, "token.reveal");
      if (publish !== true) return publish;
      if (request.body.playing && !track.playing) return badRequest(reply, "Start map ambience with a scene cue.");
    }
    if (tableSoundFromUrl(track.url) && ["name", "url", "kind", "loop"].some((key) => key in request.body)) {
      return badRequest(reply, "Built-in sounds have fixed sources and names.");
    }
    const kind = request.body.kind === undefined ? track.kind : normalizeAudioTrackKind(request.body.kind);
    const layerChanged = kind !== track.kind;
    if (layerChanged && sceneMixUsesTrack(store, track)) {
      return conflict(reply, "A GM must remove this track from prepared mixes before changing its layer.");
    }
    const source = request.body.url === undefined ? track.url : normalizeAudioTrackUrl(request.body.url);
    if ((request.body.url !== undefined || request.body.playing) &&
        (!source || (!tableSoundFromUrl(source) && !soundSourceAvailable(source, track.campaignId, store.state.assets)))) {
      return badRequest(reply, "Choose an available audio source.");
    }
    if (request.body.name !== undefined) {
      const name = typeof request.body.name === "string" ? request.body.name.trim() : "";
      if (!name) return badRequest(reply, "Audio track name is required");
      track.name = name.slice(0, 120);
    }
    if (source) track.url = source;
    track.kind = kind;
    if (typeof request.body.loop === "boolean") track.loop = request.body.loop;
    if (request.body.volume !== undefined) track.volume = normalizeAudioVolume(request.body.volume);
    if (typeof request.body.playing === "boolean") {
      const wasPlaying = track.playing;
      track.playing = request.body.playing;
      if (track.playing && !wasPlaying) track.startedAt = nowIso();
      if (!track.playing) track.startedAt = undefined;
    }
    // Moving a live track to a different bed replaces its occupant, just as Play does.
    const changes: AudioTrack[] = [];
    if (track.playing && kind !== "sfx" && (layerChanged || request.body.playing === true)) {
      for (const other of store.state.audioTracks) {
        if (other.id === track.id || other.campaignId !== track.campaignId || other.kind !== kind || !other.playing) continue;
        other.playing = false;
        other.startedAt = undefined;
        other.updatedAt = nextRevisionTimestamp(other.updatedAt);
        changes.push(other);
      }
    }
    track.updatedAt = nextRevisionTimestamp(track.updatedAt);
    changes.push(track);
    store.save();
    for (const changed of changes) {
      broadcast(createEvent({ campaignId: changed.campaignId, type: "audio.updated", actorUserId: userId, targetId: changed.id, payload: changed }));
    }
    return track;
  });

  app.delete<{ Params: { trackId: string } }>("/api/v1/audio/:trackId", async (request, reply) => {
    const track = store.state.audioTracks.find((item) => item.id === request.params.trackId);
    if (!track) return notFound(reply, "Audio track not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, track.campaignId, "scene.update");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    if (sceneMixUsesTrack(store, track)) return conflict(reply, "A GM must remove this track from prepared mixes before deleting it.");
    store.state.audioTracks = store.state.audioTracks.filter((item) => item.id !== track.id);
    store.save();
    broadcast(createEvent({ campaignId: track.campaignId, type: "audio.deleted", actorUserId: userId, targetId: track.id, payload: track }));
    return track;
  });
}
