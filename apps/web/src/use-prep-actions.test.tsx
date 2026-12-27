import type { AudioTrack, JournalEntry } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoAsset, createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { useJournalActions } from "./use-journal-actions.js";
import { useSoundboard } from "./use-soundboard.js";
import { createVisionReconciliation } from "./vision-reconciliation.js";
import { useWorkspaceRequests, type RefreshWorkspace, type SnapshotUpdates } from "./use-workspace-requests.js";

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
  const setSnapshot: SnapshotUpdates["setSnapshot"] = update => {
    snapshotRef.current = typeof update === "function" ? update(snapshotRef.current) : update;
  };
  const userId = snapshot.members[0]!.userId;
  const realtimeSelectionRef = { current: { campaignId, sceneId, userId } };
  const sceneSwitch = { current: undefined as { sceneId: string } | undefined };
  const sceneDraftDirty = { current: false };
  const setStatus = vi.fn();
  const invalidateInFlightRefreshes = vi.fn();
  const refresh = vi.fn<RefreshWorkspace>(async () => snapshotRef.current);
  let journal!: ReturnType<typeof useJournalActions>;
  let soundboard!: ReturnType<typeof useSoundboard>;
  function Probe() {
    const requests = useWorkspaceRequests(realtimeSelectionRef, snapshotRef, refresh);
    journal = useJournalActions({
      snapshot, snapshotRef, handouts: [], requests, invalidateInFlightRefreshes, setStatus,
      onRefreshSharedState: async () => { await refresh(); },
      setSnapshot
    });
    soundboard = useSoundboard({
      seat: { store: createVisionReconciliation(), userId, sceneId }, canManage: true, mapScene: snapshot.scenes[0],
      followLive: true, sceneSwitch, sceneDraftDirty,
      campaignId, snapshotRef, setSnapshot, realtimeSelectionRef, requests, refresh, setStatus
    });
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return {
    journal, controls: soundboard.controls, campaignId, realtimeSelectionRef, snapshotRef,
    setStatus, invalidateInFlightRefreshes, refresh, sceneSwitch, sceneDraftDirty
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("journal actions", () => {
  function writingPlayer() {
    const work = prepWorkspace();
    const seat = work.snapshotRef.current.members[0]!;
    seat.role = "player";
    seat.permissions = ["campaign.read", "actor.read", "journal.read", "journal.create", "journal.update"];
    const entry: JournalEntry = {
      id: "private-letter", campaignId: work.campaignId, title: "Letter to the GM", body: "Meet me by the gate.",
      visibility: "gm_only", visibleToUserIds: [], visibleToActorIds: [], tags: [],
      createdBy: seat.userId, updatedBy: seat.userId, createdAt, updatedAt,
    };
    const draft = { ...entry, kind: "entry" as const, tags: "", links: [], idempotencyKey: "send-once" };
    return { ...work, entry, draft, seat };
  }

  it("confirms a player's GM-only save without adding the writer or showing the returned private record", async () => {
    const { journal, snapshotRef, entry, draft, setStatus } = writingPlayer();
    const send = vi.spyOn(api, "apiPost").mockResolvedValue(entry);
    const notify = vi.fn();
    await journal.createJournal(draft, notify);
    expect(send.mock.calls[0]![1]).toMatchObject({ visibility: "gm_only", visibleToUserIds: [], visibleToActorIds: [] });
    expect(snapshotRef.current.journals).toEqual([]);
    expect(notify).toHaveBeenCalledWith("Saved for GMs. This record won’t appear in your journal.");
    expect(setStatus).toHaveBeenCalledWith(notify.mock.calls[0]![0]);
  });

  it("removes a newly restricted edit and keeps a later readable version if the old response arrives last", async () => {
    const { journal, snapshotRef, entry, draft, seat } = writingPlayer();
    const before = { ...entry, visibility: "public" as const, updatedAt: createdAt };
    const after = { ...entry, visibility: "specific_players" as const, visibleToUserIds: ["friend"] };
    const edit = { ...draft, visibility: after.visibility, visibleToUserIds: after.visibleToUserIds, expectedUpdatedAt: createdAt };
    const patch = vi.spyOn(api, "apiPatch").mockResolvedValue(after);
    const notify = vi.fn();
    const reference = { ...before, id: "index", title: "Index", body: "", links: [
      { id: "private-link", targetType: "journal" as const, targetId: entry.id, label: "Old title" },
      { id: "other-link", targetType: "scene" as const, targetId: entry.id },
    ] };
    snapshotRef.current.journals = [before, reference];
    await journal.updateJournal(before, edit, notify);
    expect(patch.mock.calls[0]![1]).toMatchObject({ visibleToUserIds: ["friend"] });
    expect(snapshotRef.current.journals).toEqual([{ ...reference, links: [reference.links[1]] }]);
    expect(notify).toHaveBeenCalledWith(expect.stringContaining("Saved for the selected players"));

    const newer = { ...after, visibleToUserIds: [seat.userId], updatedAt: "2026-07-17T12:02:00.000Z" };
    snapshotRef.current.journals = [before];
    const pending = journal.updateJournal(before, edit, notify);
    snapshotRef.current = { ...snapshotRef.current, journals: [newer] };
    await pending;
    expect(snapshotRef.current.journals).toEqual([newer]);
    expect(notify).toHaveBeenLastCalledWith(expect.stringContaining("Check the current journal"));
  });

  it("checks character ownership when the response arrives and preserves direct player grants", async () => {
    const { journal, snapshotRef, entry, draft, seat } = writingPlayer();
    const audience = { visibility: "specific_characters" as const, visibleToActorIds: ["scout"] };
    const send = vi.spyOn(api, "apiPost").mockResolvedValue({ ...entry, ...audience });
    const notify = vi.fn();
    const scout = snapshotRef.current.actors[0]!;
    scout.ownerUserId = seat.userId;
    const pending = journal.createJournal({ ...draft, ...audience }, notify);
    snapshotRef.current = { ...snapshotRef.current, actors: [{ ...scout, ownerUserId: "friend" }] };
    await pending;
    expect(snapshotRef.current.journals).toEqual([]);
    expect(notify).toHaveBeenCalledWith(expect.stringContaining("selected characters’ owners"));

    const direct = { ...entry, visibility: "specific_players" as const, visibleToUserIds: [seat.userId] };
    send.mockResolvedValueOnce(direct);
    await journal.createJournal({ ...draft, visibility: direct.visibility, visibleToUserIds: direct.visibleToUserIds, idempotencyKey: "direct" });
    expect(snapshotRef.current.journals).toEqual([direct]);
  });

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
  it("applies a cue without overtaking a newer map choice during either the command or scene load", async () => {
    vi.stubGlobal("window", { crypto: globalThis.crypto });
    const { controls, campaignId, realtimeSelectionRef, refresh, sceneSwitch, sceneDraftDirty } = prepWorkspace();
    const source = realtimeSelectionRef.current.sceneId;
    vi.spyOn(api, "apiPost").mockResolvedValue({ activated: true, playing: 1, weatherChanged: false });
    const play = () => controls.onCue({
      mode: "mix", layers: [{ sound: "rain", volume: .5 }], expectedPlaying: [],
      scene: { sceneId: "hall", expectedUpdatedAt: updatedAt, expectedActiveSceneId: source, activate: true },
    });
    const pending = play();
    sceneSwitch.current = { sceneId: "tower" };
    await expect(pending).resolves.toBe(true);
    expect(refresh).toHaveBeenCalledWith(campaignId, source, { syncStatus: false, selectSceneOnLoad: undefined });

    sceneSwitch.current = undefined;
    await expect(play()).resolves.toBe(true);
    const [, target, options] = refresh.mock.calls[1]!;
    expect(target).toBe("hall");
    const canFollow = options!.selectSceneOnLoad!;
    expect(canFollow()).toBe(true);
    sceneSwitch.current = { sceneId: "tower" };
    expect(canFollow()).toBe(false);
    sceneSwitch.current = undefined;
    sceneDraftDirty.current = true;
    expect(canFollow()).toBe(false);
  });

  it("reads a superseded live destination once more without playing the cue twice", async () => {
    const { controls, realtimeSelectionRef, snapshotRef, refresh } = prepWorkspace();
    const source = realtimeSelectionRef.current.sceneId;
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({ activated: true, playing: 1, weatherChanged: false });
    const destination = { ...snapshotRef.current.scenes[0]!, id: "hall", active: true };
    const arrived = { ...snapshotRef.current, scenes: [destination] };
    refresh.mockResolvedValueOnce(arrived).mockImplementationOnce(async (_, scene, options) => {
      expect(scene).toBe("hall");
      expect(options?.selectSceneOnLoad?.({ ...arrived, scenes: [{ ...destination, active: false }] })).toBe(false);
      expect(options?.selectSceneOnLoad?.(arrived)).toBe(true);
      realtimeSelectionRef.current.sceneId = destination.id;
      return arrived;
    });
    await expect(controls.onCue({
      mode: "mix", layers: [{ sound: "rain", volume: .5 }], expectedPlaying: [],
      scene: { sceneId: "hall", expectedUpdatedAt: updatedAt, expectedActiveSceneId: source, activate: true },
    })).resolves.toBe(true);
    expect(post).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(realtimeSelectionRef.current.sceneId).toBe("hall");
  });

  it("counts a confirmed sound as played if the following read fails", async () => {
    const { controls, refresh, setStatus } = prepWorkspace();
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({ activated: false, playing: 1, weatherChanged: false });
    refresh.mockRejectedValueOnce(new Error("Read unavailable"));
    await expect(controls.onCue({ mode: "mix", layers: [{ sound: "rain", volume: .5 }], expectedPlaying: [] })).resolves.toBe(true);
    expect(post).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledOnce();
    expect(setStatus).toHaveBeenCalledWith(expect.stringContaining("Cue applied"));
  });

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
    const upload = vi.spyOn(api, "apiUploadAsset").mockRejectedValueOnce(new Error("File rejected"));
    vi.spyOn(api, "apiPost").mockRejectedValue(new Error("Link rejected"));
    const options = { kind: "music", name: "Retain me", loop: true } as const;
    const accepted = vi.fn();
    await expect(controls.onCreateTrack({ ...options, url: "unsupported:example" }, accepted)).rejects.toThrow("Link rejected");
    await expect(controls.onUploadTrack(new File(["bad"], "bad.mp3"), options, accepted)).rejects.toThrow("File rejected");
    const asset = createBlankCanvasDemoAsset({ id: "music", name: "Theme", url: "/theme.mp3", mimeType: "audio/mpeg", sizeBytes: 4 });
    upload.mockResolvedValueOnce({ asset });
    await expect(controls.onUploadTrack(new File(["song"], "theme.mp3"), options, accepted)).rejects.toThrow("Link rejected");
    expect(accepted).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(setStatus).not.toHaveBeenCalled();
  });

  it.each(["link", "upload"])("retires a saved %s once before a failed track list refresh", async source => {
    vi.stubGlobal("window", { crypto: globalThis.crypto });
    const { controls, refresh, setStatus, campaignId, snapshotRef, realtimeSelectionRef } = prepWorkspace();
    const asset = createBlankCanvasDemoAsset({ id: "music", name: "Theme", url: "/theme.mp3", mimeType: "audio/mpeg", sizeBytes: 4 });
    vi.spyOn(api, "apiUploadAsset").mockResolvedValue({ asset });
    const options = { name: "Theme", kind: "music", loop: true } as const;
    const track: AudioTrack = {
      ...options, id: "theme", campaignId, createdBy: realtimeSelectionRef.current.userId,
      url: asset.url, playing: false, volume: .5, createdAt, updatedAt
    };
    const post = vi.spyOn(api, "apiPost").mockResolvedValue(track);
    const steps: string[] = [];
    const accepted = () => { steps.push("accepted"); };
    refresh.mockImplementationOnce(async () => {
      steps.push("refresh");
      throw new Error("Read failed");
    });
    const result = source === "link"
      ? await controls.onCreateTrack({ ...options, url: asset.url }, accepted)
      : await controls.onUploadTrack(new File(["song"], "theme.mp3"), options, accepted);
    expect(steps).toEqual(["accepted", "refresh"]);
    expect(result).toBe("refresh-needed");
    expect(snapshotRef.current.audioTracks).toEqual([track]);
    expect(post).toHaveBeenCalledOnce();
    expect(setStatus).toHaveBeenCalledWith(expect.stringContaining("Theme"));
  });

  function libraryWorkspace() {
    const work = prepWorkspace();
    const sound = (id: string) => {
      const input = { name: id, url: `/api/v1/assets/${id}/blob`, kind: "sfx", loop: false } as const;
      work.snapshotRef.current.assets.push(createBlankCanvasDemoAsset({ ...input, id, mimeType: "audio/wav", sizeBytes: 64 }));
      const track: AudioTrack = {
        ...input, id: "track-" + id, campaignId: work.campaignId, createdBy: work.realtimeSelectionRef.current.userId,
        playing: false, volume: .5, createdAt, updatedAt
      };
      return { input, track };
    };
    return { ...work, bell: sound("bell"), rain: sound("rain") };
  }

  it("shares an in-flight library add across remounted cards and a different pending sound", async () => {
    const { controls, bell, rain, refresh, snapshotRef } = libraryWorkspace();
    let release!: () => void;
    const delay = new Promise<void>(resolve => { release = resolve; });
    const post = vi.spyOn(api, "apiPost").mockReturnValueOnce(delay.then(() => bell.track)).mockReturnValueOnce(delay.then(() => rain.track));
    const first = controls.onCreateTrack(bell.input);
    const second = controls.onCreateTrack(rain.input);
    const remounted = controls.onCreateTrack(bell.input);
    release();
    expect(await Promise.all([first, second, remounted])).toEqual(["added", "added", "added"]);
    expect(post).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(snapshotRef.current.audioTracks).toEqual([bell.track, rain.track]);
  });

  it("reuses an unconfirmed library key after another sound without merging an explicit link", async () => {
    const { controls, bell, rain } = libraryWorkspace();
    const post = vi.spyOn(api, "apiPost").mockRejectedValueOnce(new Error("Connection lost"))
      .mockResolvedValueOnce(rain.track).mockResolvedValue(bell.track);
    await expect(controls.onCreateTrack(bell.input)).rejects.toThrow("Connection lost");
    await controls.onCreateTrack(rain.input);
    const retry = controls.onCreateTrack(bell.input);
    const accepted = vi.fn();
    await Promise.all([retry, controls.onCreateTrack(bell.input, accepted)]);
    const keys = post.mock.calls.map(([, , options]) => options?.idempotencyKey);
    expect(keys).toHaveLength(4);
    expect(keys[2]).toBe(keys[0]);
    expect(new Set(keys).size).toBe(3);
    expect(accepted).toHaveBeenCalledOnce();
  });

  it("does not share a pending sound across a replaced seat or a switch to another user", async () => {
    const { controls, bell, snapshotRef, realtimeSelectionRef } = libraryWorkspace();
    const post = vi.spyOn(api, "apiPost").mockResolvedValue(bell.track);
    const first = controls.onCreateTrack(bell.input);
    snapshotRef.current.members[0]!.id = "replacement-seat";
    const replacement = controls.onCreateTrack(bell.input);
    realtimeSelectionRef.current.userId = "other";
    await expect(controls.onCreateTrack(bell.input)).rejects.toThrow("active table changed");
    await Promise.all([first, replacement]);
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[0]![2]?.idempotencyKey).not.toBe(post.mock.calls[1]![2]?.idempotencyKey);
    expect(snapshotRef.current.audioTracks).toEqual([]);
  });

  it.each([
    { asOf: updatedAt, added: false },
    { asOf: createdAt, added: true },
    { asOf: "2026-07-17T11:59:59.999Z", added: true }
  ])("merges a delayed receipt only if the missing track could be newer than the list at $asOf", async ({ asOf, added }) => {
    const { controls, snapshotRef, refresh, bell } = libraryWorkspace();
    vi.spyOn(api, "apiPost").mockResolvedValue(bell.track);
    refresh.mockRejectedValueOnce(new Error("Offline"));
    const saving = controls.onCreateTrack(bell.input);
    snapshotRef.current = { ...snapshotRef.current, audioTracks: [], audioTracksAsOf: asOf };
    expect(await saving).toBe("refresh-needed");
    expect(snapshotRef.current.audioTracks).toEqual(added ? [bell.track] : []);
  });

  it.each(["revoked access", "another user", "a newer broadcast", "an unexpected playing receipt"])("keeps the receiving track list after %s", async reason => {
    const { controls, campaignId, snapshotRef, realtimeSelectionRef, refresh } = prepWorkspace();
    const input = { name: "Bell", url: "/api/v1/assets/bell/blob", kind: "sfx", loop: false } as const;
    const track: AudioTrack = {
      ...input, id: "bell", campaignId, createdBy: realtimeSelectionRef.current.userId,
      playing: reason === "an unexpected playing receipt", volume: .5, createdAt, updatedAt: createdAt
    };
    vi.spyOn(api, "apiPost").mockResolvedValue(track);
    refresh.mockRejectedValueOnce(new Error("Offline"));
    const saving = controls.onCreateTrack(input);
    if (reason === "revoked access") snapshotRef.current.members[0]!.permissions = ["campaign.read"];
    if (reason === "another user") snapshotRef.current.session!.user.id = "other";
    if (reason === "a newer broadcast") snapshotRef.current.audioTracks = [{ ...track, playing: true, updatedAt }];
    const before = snapshotRef.current;
    await saving;
    expect(snapshotRef.current).toBe(before);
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
    const accepted = vi.fn();
    const pending = controls.onUploadTrack(new File(["song"], "theme.mp3", { type: "audio/mpeg" }), { kind: "ambient", loop: true }, accepted);
    realtimeSelectionRef.current.userId = "guest";
    await expect(pending).resolves.toBeUndefined();
    expect(accepted).not.toHaveBeenCalled();
    expect(upload).toHaveBeenCalledOnce();
    expect(post).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });
});
