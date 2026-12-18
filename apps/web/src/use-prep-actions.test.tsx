import type { AudioTrack, JournalEntry } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoAsset, createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { useJournalActions } from "./use-journal-actions.js";
import { useSoundboard } from "./use-soundboard.js";
import { createVisionReconciliation } from "./vision-reconciliation.js";
import { useWorkspaceRequests } from "./use-workspace-requests.js";

const createdAt = "2026-07-17T12:00:00.000Z";
const updatedAt = "2026-07-17T12:01:00.000Z";

function prepWorkspace() {
  const snapshot = createBlankCanvasDemoSnapshot(createdAt);
  const { campaignId, id: sceneId } = snapshot.scenes[0]!;
  snapshot.actors = ["scout", "ranger"].map((name) => ({
    id: name, campaignId, name, type: "hero", ownerUserId: "friend", systemId: "fantasy",
    data: {}, permissions: {}, createdAt, updatedAt
  }));
  const snapshotRef = { current: snapshot };
  const realtimeSelectionRef = { current: { campaignId, sceneId, userId: "gm" } };
  const setStatus = vi.fn();
  const invalidateInFlightRefreshes = vi.fn();
  const refresh = vi.fn(async () => snapshotRef.current);
  let journal!: ReturnType<typeof useJournalActions>;
  let soundboard!: ReturnType<typeof useSoundboard>;
  function Probe() {
    const requests = useWorkspaceRequests(realtimeSelectionRef, snapshotRef, refresh);
    journal = useJournalActions({
      snapshot, snapshotRef, handouts: [], requests, invalidateInFlightRefreshes, setStatus,
      onRefreshSharedState: async () => { await refresh(); },
      setSnapshot: (update) => {
        snapshotRef.current = typeof update === "function" ? update(snapshotRef.current) : update;
      }
    });
    soundboard = useSoundboard({
      seat: { store: createVisionReconciliation(), userId: "gm", sceneId }, canManage: true, mapScene: snapshot.scenes[0],
      campaignId, snapshotRef, realtimeSelectionRef, requests, refresh, setStatus
    });
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return {
    journal, controls: soundboard.controls, campaignId, realtimeSelectionRef, snapshotRef,
    setStatus, invalidateInFlightRefreshes, refresh
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("journal actions", () => {
  it("sends only selected characters so access can follow ownership and never grant a user separately", async () => {
    const { campaignId, journal, snapshotRef } = prepWorkspace();
    const entry: JournalEntry = {
      id: "entry", campaignId, title: "Secret", body: "Through the gate", visibility: "specific_characters",
      visibleToUserIds: [], visibleToActorIds: ["scout", "ranger"], tags: ["city", "hint"],
      createdBy: "gm", updatedBy: "gm", createdAt, updatedAt
    };
    const post = vi.spyOn(api, "apiPost").mockResolvedValue(entry);
    await journal.createJournal({
      kind: "entry", title: " Secret ", body: " Through the gate ", visibility: entry.visibility,
      visibleToUserIds: ["gm"], visibleToActorIds: entry.visibleToActorIds, tags: "city, , hint", links: [],
      idempotencyKey: "create-once"
    });
    expect(post).toHaveBeenCalledExactlyOnceWith("/api/v1/campaigns/" + campaignId + "/journal", expect.objectContaining({
      title: entry.title, body: entry.body, tags: entry.tags,
      visibleToUserIds: entry.visibleToUserIds, visibleToActorIds: entry.visibleToActorIds
    }), { idempotencyKey: "create-once", onReplay: expect.any(Function) });
    expect(snapshotRef.current.journals).toEqual([entry]);
  });

  it("refreshes on replay without reviving removed journal entries, even when refresh fails", async () => {
    const { campaignId, journal, snapshotRef, refresh, setStatus } = prepWorkspace();
    const previous = { id: "removed", title: "Removed private title", campaignId, updatedAt } as JournalEntry;
    vi.spyOn(api, "apiPost").mockImplementation(async (_path, _body, options) => {
      options?.onReplay?.();
      return previous;
    });
    await journal.createJournal({
      kind: "entry", title: previous.title, body: "Old edition", visibility: "gm_only",
      visibleToActorIds: [], visibleToUserIds: [], tags: "", links: [], idempotencyKey: "create-once"
    });
    expect(refresh).toHaveBeenCalledOnce();
    refresh.mockRejectedValueOnce(new Error("Offline"));
    await journal.reviewJournalCanon(previous, "canonical", "", "review-once");
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(snapshotRef.current.journals).toEqual([]);
    expect(setStatus).toHaveBeenLastCalledWith(expect.stringContaining("Refresh the campaign"));
    expect(setStatus.mock.calls.flat().join(" ")).not.toContain(previous.title);
  });

  it("does not insert an old account's journal result into a shared campaign", async () => {
    const { campaignId, journal, realtimeSelectionRef, invalidateInFlightRefreshes, setStatus } = prepWorkspace();
    vi.spyOn(api, "apiPost").mockResolvedValue({ id: "entry", campaignId });
    const pending = journal.createJournal({
      kind: "entry", title: "Clue", body: "At the arch", visibility: "gm_only",
      visibleToActorIds: [], visibleToUserIds: [], tags: "", links: [], idempotencyKey: "create-once"
    });
    realtimeSelectionRef.current.userId = "guest";
    await pending;
    expect(invalidateInFlightRefreshes).not.toHaveBeenCalled();
    expect(setStatus).not.toHaveBeenCalled();
  });
});

describe("soundboard actions", () => {
  it("applies private scene sounds only to the reviewed scene revision and seat", async () => {
    const { controls, refresh, snapshotRef, realtimeSelectionRef } = prepWorkspace();
    const editor = controls.mapEditor!;
    const soundZones = [{ sound: "stream" as const, walls: "block" as const, x: 200, y: 200, radius: 150, volume: .6 }];
    const patch = vi.spyOn(api, "apiPatch").mockResolvedValue(editor.scene);
    await editor.save(editor.scene, soundZones);
    expect(patch).toHaveBeenCalledExactlyOnceWith("/api/v1/scenes/" + editor.scene.id, { soundZones, expectedUpdatedAt: editor.scene.updatedAt },
      { idempotencyKey: expect.any(String), signal: expect.any(AbortSignal) });
    expect(refresh).toHaveBeenCalledOnce();
    snapshotRef.current.scenes[0] = { ...editor.scene, updatedAt };
    await expect(editor.save(editor.scene, soundZones)).rejects.toThrow("The scene changed");
    realtimeSelectionRef.current.userId = "friend";
    await expect(editor.save(editor.scene, soundZones)).rejects.toThrow("The active map changed");
    expect(patch).toHaveBeenCalledOnce();
  });

  it("reports failed file and link requests to the open form so it can keep the draft", async () => {
    vi.stubGlobal("window", { crypto: globalThis.crypto });
    const { controls, refresh, setStatus } = prepWorkspace();
    vi.spyOn(api, "apiUploadAsset").mockRejectedValue(new Error("File rejected"));
    vi.spyOn(api, "apiPost").mockRejectedValue(new Error("Link rejected"));
    const options = { kind: "music", name: "Retain me", loop: true } as const;
    await expect(controls.onCreateTrack({ ...options, url: "unsupported:example" })).rejects.toThrow("Link rejected");
    await expect(controls.onUploadTrack(new File(["bad"], "bad.mp3"), options)).rejects.toThrow("File rejected");
    expect(refresh).not.toHaveBeenCalled();
    expect(setStatus).not.toHaveBeenCalled();
  });

  it("toggles against the current revision even when playback changed remotely", async () => {
    const { campaignId, snapshotRef, controls, refresh } = prepWorkspace();
    const track: AudioTrack = {
      id: "storm", campaignId, createdBy: "gm", name: "Storm", kind: "ambient", url: "/storm.mp3",
      loop: true, playing: true, volume: 0.5, createdAt, updatedAt
    };
    snapshotRef.current.audioTracks = [track];
    const patch = vi.spyOn(api, "apiPatch").mockResolvedValue({ ...track, playing: false });
    await controls.onToggleTrack({ ...track, playing: false, updatedAt: createdAt });
    expect(patch).toHaveBeenCalledExactlyOnceWith("/api/v1/audio/storm", { playing: false, expectedUpdatedAt: updatedAt },
      { idempotencyKey: expect.any(String), signal: expect.any(AbortSignal) });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("does not create a track when the user changes after uploading its file", async () => {
    vi.stubGlobal("window", { crypto: globalThis.crypto });
    const { controls, realtimeSelectionRef, refresh } = prepWorkspace();
    const asset = createBlankCanvasDemoAsset({ id: "music", name: "Theme", url: "/theme.mp3", mimeType: "audio/mpeg", sizeBytes: 4 });
    const upload = vi.spyOn(api, "apiUploadAsset").mockResolvedValue({ asset });
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({});
    const pending = controls.onUploadTrack(new File(["song"], "theme.mp3", { type: "audio/mpeg" }), { kind: "ambient", loop: true });
    realtimeSelectionRef.current.userId = "guest";
    await pending;
    expect(upload).toHaveBeenCalledOnce();
    expect(post).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });
});
