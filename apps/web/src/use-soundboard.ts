import type { AudioTrack } from "@open-tabletop/core";
import type { AudioCueCommand, AudioCueResult } from "@open-tabletop/api-contracts/audio-cue";
import { useState, type RefObject } from "react";
import { ApiError, apiDelete, apiPatch, apiPost, apiUploadAsset } from "./api.js";
import { useLocalAudio } from "./use-local-audio.js";
import { audioTrackNameFromFile } from "./audio-workspace.js";
import type { AppendMutationAttempt } from "./append-mutation-idempotency.js";
import { errorMessage } from "./sheet-format.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import type { RefreshWorkspace, SnapshotUpdates, WorkspaceRequests, WorkspaceSelection } from "./use-workspace-requests.js";

interface SoundboardOptions {
  campaignId: string;
  canManage?: boolean;
  followLive?: boolean;
  sceneDraftDirty?: RefObject<boolean>;
  snapshotRef: SnapshotUpdates["snapshotRef"];
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  requests: Pick<WorkspaceRequests, "runWorkspaceBoundAction" | "workspaceBoundRequestIsCurrent" | "beginAppendMutation" | "completeAppendMutation">;
  refresh: RefreshWorkspace;
  setStatus(message: string): void;
  reportError(error: unknown): void;
}

export function useSoundboard(options: SoundboardOptions) {
  const { campaignId, snapshotRef, realtimeSelectionRef, requests, refresh, setStatus, reportError } = options;
  const { runWorkspaceBoundAction, workspaceBoundRequestIsCurrent, beginAppendMutation, completeAppendMutation } = requests;
  const [audioSoundboardOpen, setAudioSoundboardOpen] = useState(false);
  const userId = realtimeSelectionRef.current.userId;
  const { playback, listening } = useLocalAudio(campaignId, userId, audioSoundboardOpen, Boolean(options.canManage));

  function refreshAudio(campaignId: string) {
    return refresh(campaignId, realtimeSelectionRef.current.sceneId);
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
          const canFollow = () => workspaceBoundRequestIsCurrent(request) && realtimeSelectionRef.current.sceneId === fromScene && !options.sceneDraftDirty?.current;
          const follow = result.activated && options.followLive && canFollow() ? command.scene?.sceneId : undefined;
          await refresh(request.campaignId, follow ?? realtimeSelectionRef.current.sceneId, { syncStatus: false, selectSceneOnLoad: follow ? canFollow : undefined });
          if (!workspaceBoundRequestIsCurrent(request)) return;
          completeAppendMutation(scope, attempt);
          setStatus(result.activated ? "Scene live" : result.playing ? "Table audio updated" : "Table audio stopped");
          applied = true;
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

  async function createAudioTrack(input: { name: string; url: string; kind: AudioTrack["kind"]; loop: boolean }) {
    const attemptScope = "audio-track:url";
    const attempt = beginAppendMutation(attemptScope, { campaignId, ...input });
    try {
      await runWorkspaceBoundAction(
        (request) => apiPost<AudioTrack>(`/api/v1/campaigns/${request.campaignId}/audio`, input, { signal: request.controller.signal, idempotencyKey: attempt.idempotencyKey }),
        async (_track, request) => {
          completeAppendMutation(attemptScope, attempt);
          setStatus(`Added ${input.name} to the soundboard`);
          await refreshAudio(request.campaignId);
        }
      );
    } catch (error) {
      reportError(error);
    }
  }

  async function uploadAudioTrack(file: File, input: { name?: string; kind: AudioTrack["kind"]; loop: boolean }) {
    const name = input.name?.trim() || audioTrackNameFromFile(file);
    const uploadScope = "asset-audio";
    const uploadAttempt = beginAppendMutation(uploadScope, { campaignId, name: file.name, size: file.size, type: file.type, lastModified: file.lastModified, kind: input.kind });
    const trackScope = "audio-track:upload";
    let trackAttempt: AppendMutationAttempt | undefined;
    try {
      setStatus(`Uploading ${file.name} to the soundboard...`);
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
        async (_track, request) => {
          completeAppendMutation(uploadScope, uploadAttempt);
          if (trackAttempt) completeAppendMutation(trackScope, trackAttempt);
          setStatus(`Uploaded ${name} to the soundboard`);
          await refreshAudio(request.campaignId);
        }
      );
    } catch (error) {
      setStatus(`Audio upload failed: ${errorMessage(error)}`);
    }
  }

  async function toggleAudioTrack(track: AudioTrack) {
    try {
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
    } catch (error) {
      reportError(error);
    }
  }

  async function deleteAudioTrack(track: AudioTrack) {
    try {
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
    } catch (error) {
      reportError(error);
    }
  }

  return {
    audioSoundboardOpen, setAudioSoundboardOpen,
    playback,
    controls: {
      ...listening, onCue: applyAudioCue,
      onToggleTrack: toggleAudioTrack,
      onDeleteTrack: deleteAudioTrack,
      onCreateTrack: createAudioTrack,
      onUploadTrack: uploadAudioTrack,
      onClose: () => setAudioSoundboardOpen(false)
    }
  };
}
