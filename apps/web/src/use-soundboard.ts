import type { AudioTrack, MapAsset, Scene, SceneMixLayer, ScenePhase, SceneSoundZone } from "@open-tabletop/core";
import { canPreparePrivateMap } from "./private-map-draft-key.js";
import { canFollowScene, type SceneFollowState } from "./active-scene-state.js";
import type { AudioSeat } from "./map-audio.js";
import type { AudioCueCommand, AudioCueResult } from "@open-tabletop/api-contracts/audio-cue";
import { useRef, useState, type RefObject } from "react";
import { ApiError, apiDelete, apiPatch, apiPost, apiUploadAsset, type CampaignMemberInfo, type Snapshot } from "./api.js";
import { useLocalAudio } from "./use-local-audio.js";
import { audioTrackNameFromFile } from "./audio-workspace.js";
import { isLibrarySound, mergeTrackReceipt } from "./audio-library.js";
import type { AppendMutationAttempt } from "./append-mutation-idempotency.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import { activeTableSeat, seatStorageScope } from "./table-seat.js";
import type { RefreshWorkspace, SnapshotUpdates, WorkspaceRequests, WorkspaceSelection } from "./use-workspace-requests.js";

type TrackSave = "added" | "refresh-needed";

interface SoundboardOptions extends SceneFollowState, SnapshotUpdates {
  campaignId: string;
  seat: AudioSeat;
  deviceSeat?: CampaignMemberInfo;
  mapScene?: Scene;
  mapAsset?: MapAsset;
  canManage?: boolean;
  followLive?: boolean;
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  requests: Pick<WorkspaceRequests, "runWorkspaceBoundAction" | "workspaceBoundRequestIsCurrent" | "beginAppendMutation" | "completeAppendMutation">;
  refresh: RefreshWorkspace;
  setStatus(message: string): void;
}

export function useSoundboard(options: SoundboardOptions) {
  const { campaignId, snapshotRef, realtimeSelectionRef, requests, refresh, setStatus } = options;
  const { runWorkspaceBoundAction, workspaceBoundRequestIsCurrent, beginAppendMutation, completeAppendMutation } = requests;
  const [audioSoundboardOpen, setAudioSoundboardOpen] = useState(false);
  const [captionTarget, setCaptionTarget] = useState<HTMLDivElement | null>(null);
  const libraryAdds = useRef(new Map<string, Promise<TrackSave | undefined>>());
  const userId = realtimeSelectionRef.current.userId;
  const { playback, listening } = useLocalAudio(campaignId, userId, audioSoundboardOpen, Boolean(options.canManage));

  function refreshAudio(campaignId: string) {
    return refresh(campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
  }

  function latestTrack(track: AudioTrack) {
    return snapshotRef.current.audioTracks.find((candidate) => candidate.id === track.id) ?? track;
  }

  async function applyAudioCue(command: AudioCueCommand): Promise<boolean> {
    if (command.scene && options.sceneDraftDirty?.current) throw new Error("Save or discard pending scene edits before changing the live scene.");
    const scope = "audio:cue:" + JSON.stringify([campaignId, userId]);
    const attempt = beginAppendMutation(scope, command);
    const fromScene = realtimeSelectionRef.current.sceneId;
    let applied = false;
    try {
      await runWorkspaceBoundAction(
        (request) => {
          if (request.campaignId !== campaignId || request.userId !== userId) throw new Error("The active table changed. Reopen the soundboard.");
          return apiPost<AudioCueResult>(`/api/v1/campaigns/${request.campaignId}/audio/cue`, command, {
            signal: request.controller.signal, idempotencyKey: attempt.idempotencyKey
          });
        },
        async (result, request) => {
          completeAppendMutation(scope, attempt);
          const target = result.activated && options.followLive ? command.scene?.sceneId : undefined;
          const canFollow = (loaded?: Snapshot) => workspaceBoundRequestIsCurrent(request) &&
            canFollowScene(options, fromScene, realtimeSelectionRef.current.sceneId) &&
            (!loaded || loaded.scenes.some(scene => scene.id === target && scene.active));
          const follow = target && canFollow() ? target : undefined;
          const read = () => refresh(request.campaignId, follow ?? realtimeSelectionRef.current.sceneId, {
            syncStatus: false, selectSceneOnLoad: follow ? canFollow : undefined
          });
          let message = command.scene?.phaseId ? "Phase applied to the table" : result.activated ? "Scene live" : result.playing ? "Table audio updated" : "Table audio stopped";
          try {
            const next = await read();
            // The cue's own broadcast can supersede a slow map preload.
            // Retry only the read, and only while this is still the live map.
            if (follow && follow !== fromScene && canFollow(next)) await read();
          } catch {
            message = "Cue applied. Reload the table to see the latest changes.";
          }
          if (!workspaceBoundRequestIsCurrent(request)) return;
          applied = true;
          setStatus(message);
        }
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 409 && realtimeSelectionRef.current.campaignId === campaignId && realtimeSelectionRef.current.userId === userId) {
        await refresh(campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
      }
      throw error;
    }
    return applied;
  }

  async function saveMapAudio(scene: Scene, update: { soundZones: SceneSoundZone[] } | { sceneMix: SceneMixLayer[] } | { scenePhases: ScenePhase[] }) {
    if (options.sceneDraftDirty?.current) throw new Error("Save or discard pending scene edits first.");
    const payload = { ...update, expectedUpdatedAt: scene.updatedAt };
    const kind = "scenePhases" in update ? "phases" : "sceneMix" in update ? "mix" : "sounds";
    const status = "scenePhases" in update ? "Saved encounter phases" : "sceneMix" in update ? (update.sceneMix.length ? "Saved scene mix" : "Removed scene mix") : "Saved map sounds";
    try {
      await runWorkspaceBoundAction(
        (request) => {
          if (request.campaignId !== scene.campaignId || request.userId !== userId || realtimeSelectionRef.current.sceneId !== scene.id) {
            throw new Error("The active map changed. Reopen the soundboard.");
          }
          if (snapshotRef.current.scenes.find((map) => map.id === scene.id)?.updatedAt !== scene.updatedAt) {
            throw new Error("The scene changed. Reload its map sounds before saving.");
          }
          return apiPatch<Scene>(`/api/v1/scenes/${scene.id}`, payload, {
            signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`scene:${kind}:${scene.id}`, scene.updatedAt, payload)
          });
        },
        async (_scene, request) => {
          await refreshAudio(request.campaignId);
          if (workspaceBoundRequestIsCurrent(request)) setStatus(status);
        }
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 409 && realtimeSelectionRef.current.campaignId === campaignId && realtimeSelectionRef.current.userId === userId) {
        await refreshAudio(campaignId);
      }
      throw error;
    }
  }

  // Store the confirmed track before the follow-up read. Studio and the
  // soundboard can both remount while that read is pending or offline.
  async function afterTrackAdded(track: AudioTrack, message: string, accepted?: () => void): Promise<TrackSave> {
    if (track.campaignId === campaignId && track.createdBy === userId) {
      options.setSnapshot(current => {
        const seat = activeTableSeat(current, campaignId, userId);
        return seat?.permissions.includes("scene.update") ? mergeTrackReceipt(current, track) : current;
      });
    }
    accepted?.();
    setStatus(message);
    try {
      await refreshAudio(campaignId);
      return "added";
    } catch {
      return "refresh-needed";
    }
  }

  async function createAudioTrack(input: { name: string; url: string; kind: AudioTrack["kind"]; loop: boolean }, accepted?: () => void) {
    const selection = realtimeSelectionRef.current;
    if (selection.campaignId !== campaignId || selection.userId !== userId) throw new Error("The active table changed. Reopen the soundboard.");
    // Studio and Tracks can both add the same saved sound, even while a card
    // remounts. A link entered in the form (with a draft receipt) is a separate intent.
    const current = snapshotRef.current;
    const asset = !accepted && current.assets.find(row => row.campaignId === campaignId && row.url === input.url && isLibrarySound(row));
    const seat = asset && activeTableSeat(current, campaignId, userId);
    if (asset && (!seat || !seat.permissions.includes("scene.update"))) throw new Error("The active table changed. Reopen the soundboard.");
    const libraryScope = asset && seat ? "audio-track:library:" + JSON.stringify([current.session?.session?.id, ...seatStorageScope(seat), asset.id]) : undefined;
    const pending = libraryScope && libraryAdds.current.get(libraryScope);
    if (pending) return pending;

    let saved: TrackSave | undefined;
    const attemptScope = libraryScope ?? "audio-track:url";
    const attempt = beginAppendMutation(attemptScope, { campaignId, ...input });
    const adding = runWorkspaceBoundAction(
      (request) => apiPost<AudioTrack>(`/api/v1/campaigns/${request.campaignId}/audio`, input, { signal: request.controller.signal, idempotencyKey: attempt.idempotencyKey }),
      async (track) => {
        completeAppendMutation(attemptScope, attempt);
        saved = await afterTrackAdded(track, `Added ${input.name} to the soundboard`, accepted);
      }
    ).then(() => saved);
    if (!libraryScope) return adding;
    libraryAdds.current.set(libraryScope, adding);
    try { return await adding; }
    finally { libraryAdds.current.delete(libraryScope); }
  }

  async function uploadAudioTrack(file: File, input: { name?: string; kind: AudioTrack["kind"]; loop: boolean }, accepted?: () => void) {
    let saved: TrackSave | undefined;
    const name = input.name?.trim() || audioTrackNameFromFile(file);
    const uploadScope = "asset-audio";
    const uploadAttempt = beginAppendMutation(uploadScope, { campaignId, name: file.name, size: file.size, type: file.type, lastModified: file.lastModified, kind: input.kind });
    const trackScope = "audio-track:upload";
    let trackAttempt: AppendMutationAttempt | undefined;
    await runWorkspaceBoundAction(
      async (request) => {
        const result = await apiUploadAsset({
          campaignId: request.campaignId,
          file,
          folder: "audio",
          tags: ["audio", input.kind]
        }, { signal: request.controller.signal, idempotencyKey: uploadAttempt.idempotencyKey });
        if (!workspaceBoundRequestIsCurrent(request)) return;
        const payload = {
          name,
          url: result.asset.url,
          kind: input.kind,
          loop: input.loop
        };
        trackAttempt = beginAppendMutation(trackScope, { campaignId: request.campaignId, ...payload });
        return apiPost<AudioTrack>(`/api/v1/campaigns/${request.campaignId}/audio`, payload, { signal: request.controller.signal, idempotencyKey: trackAttempt.idempotencyKey });
      },
      async (track) => {
        if (!trackAttempt || !track) return;
        completeAppendMutation(uploadScope, uploadAttempt);
        completeAppendMutation(trackScope, trackAttempt);
        saved = await afterTrackAdded(track, `Uploaded ${name} to the soundboard`, accepted);
      }
    );
    return saved;
  }

  async function toggleAudioTrack(track: AudioTrack) {
    await runWorkspaceBoundAction(
      (request) => {
        const latest = latestTrack(track);
        const payload = { playing: !latest.playing, expectedUpdatedAt: latest.updatedAt };
        return apiPatch<AudioTrack>(`/api/v1/audio/${track.id}`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`audio:toggle:${track.id}`, latest.updatedAt, payload) });
      },
      async (_updated, request) => {
        await refreshAudio(request.campaignId);
      }
    );
  }

  async function deleteAudioTrack(track: AudioTrack) {
    await runWorkspaceBoundAction(
      (request) => {
        const latest = latestTrack(track);
        return apiDelete<AudioTrack>(`/api/v1/audio/${track.id}?expectedUpdatedAt=${encodeURIComponent(latest.updatedAt)}`, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`audio:delete:${track.id}`, latest.updatedAt, {}) });
      },
      async (_deleted, request) => {
        setStatus(`Removed ${track.name} from the soundboard`);
        await refreshAudio(request.campaignId);
      }
    );
  }

  const deskSeat = options.canManage && options.deviceSeat?.campaignId === campaignId &&
    options.deviceSeat.userId === userId && options.deviceSeat.permissions.includes("scene.update")
    ? options.deviceSeat : undefined;
  return {
    audioSoundboardOpen, setAudioSoundboardOpen,
    playback: { ...playback, seat: options.seat, captionTarget, setCaptionTarget },
    controls: {
      deskSeat,
      mapEditor: options.canManage && options.mapScene ? {
        deviceSeat: deskSeat,
        scene: options.mapScene, asset: options.mapAsset,
        save: (scene: Scene, soundZones: SceneSoundZone[]) => saveMapAudio(scene, { soundZones }),
        savePhases: canPreparePrivateMap(options.mapScene, deskSeat)
          ? (scene: Scene, scenePhases: ScenePhase[]) => saveMapAudio(scene, { scenePhases }) : undefined,
        saveMix: canPreparePrivateMap(options.mapScene, deskSeat)
          ? (scene: Scene, sceneMix: SceneMixLayer[]) => saveMapAudio(scene, { sceneMix }) : undefined,
      } : undefined,
      ...listening, onCue: applyAudioCue,
      onToggleTrack: toggleAudioTrack,
      onDeleteTrack: deleteAudioTrack,
      onCreateTrack: createAudioTrack,
      onUploadTrack: uploadAudioTrack,
      onClose: () => setAudioSoundboardOpen(false)
    }
  };
}
