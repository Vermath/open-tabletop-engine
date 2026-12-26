import { tableSoundUrl } from "@open-tabletop/api-contracts/audio-cue";
import type { AudioTrack } from "@open-tabletop/core";
import { useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import AudioCueDesk from "./audio-cue-desk.js";
import { cueFromPlayback, deskKey, rememberAudio, type Playlist, type TableCue } from "./audio-cues.js";
import { cueInput, originalChanged, playlistInput, saveAudioDesk, useAudioEdit, validAudioEdit, type AudioEdit } from "./audio-edit-draft.js";
import { createTrackDraft } from "./audio-soundboard.js";
import { writeLocalDraft } from "./local-draft-storage.js";
import { devicePreferenceKeyForSeat, localDraftKeyForSeat } from "./table-seat.js";

const at = "2026-07-03T12:00:00.000Z";
const seat: CampaignMemberInfo = {
  id: "seat", campaignId: "camp", userId: "gm", role: "gm", active: true, permissions: ["scene.update"],
  user: { id: "gm", displayName: "Host", email: "test@example.com" }, createdAt: at, updatedAt: at,
};
const song: AudioTrack = {
  id: "score", name: "Local score", kind: "music", playing: true, loop: true, volume: .75,
  campaignId: "camp", createdBy: "gm", createdAt: at, updatedAt: at, url: "https://audio.example.test/song.ogg",
};
const cue: TableCue = { ...cueFromPlayback([song]), name: "Inn at dusk" };
const list: Playlist = { id: "", name: "Side B", trackIds: [song.id], next: 0 };
const key = deskKey("camp", "gm") + ":desk";
const editKey = localDraftKeyForSeat("audio-cue", seat)!;
function browser() {
  const items = new Map<string, string>();
  const store = {
    getItem: (name: string) => items.get(name) ?? null, setItem: (name: string, value: string) => items.set(name, value),
    removeItem: (name: string) => items.delete(name),
  };
  vi.stubGlobal("window", { localStorage: store });
  vi.stubGlobal("localStorage", store);
  return items;
}

// Exercise successive renders of the real hook with the same device copy.
function steps<T extends TableCue | Playlist>(
  scope: string, check: (value: unknown) => value is T, ...actions: Array<(editor: AudioEdit<T>) => void>
) {
  function Probe() {
    const [index, advance] = useState(0);
    const editor = useAudioEdit(scope, check, [], 20);
    const run = actions[index];
    if (run) { run(editor); advance(index + 1); }
    return null;
  }
  renderToStaticMarkup(<Probe />);
}
function render(deviceSeat = seat, tracks = [song]) {
  return renderToStaticMarkup(<AudioCueDesk deviceSeat={deviceSeat} storageKey={key} tracks={tracks} scenes={[]}
    canActivate busy={false} quiet={false} play={vi.fn()} toggle={vi.fn()} preview={vi.fn()} run={vi.fn()} endPreview={vi.fn()}>
    <span>File library</span>
  </AudioCueDesk>);
}
afterEach(() => vi.unstubAllGlobals());

describe("track drafts", () => {
  const trackKey = localDraftKeyForSeat("audio-track", seat)!;
  const track = { name: "Evening bells", kind: "music" } as const;
  const blank = { name: "", kind: "ambient" } as const;

  it("remembers only the editable seat's name and kind, including a kind selected first", () => {
    const items = browser();
    const editor = createTrackDraft(seat);
    editor.setValue({ name: "", kind: "music" });
    expect(createTrackDraft(seat).snapshot().value).toEqual({ name: "", kind: "music" });
    const withSource = { ...track, url: song.url, file: new File(["audio"], "private.mp3") };
    editor.setValue(withSource);
    expect(JSON.parse(items.get(trackKey)!).value).toEqual(track);
    expect(createTrackDraft(seat).snapshot()).toMatchObject({ status: "restored", value: track });
    const others: Array<CampaignMemberInfo | undefined> = [
      undefined, { ...seat, id: "replacement" }, { ...seat, role: "player" }, { ...seat, active: false }, { ...seat, permissions: [] }
    ];
    for (const other of others) expect(createTrackDraft(other).snapshot().value).toEqual(blank);
    editor.setValue(blank);
    expect(items.has(trackKey)).toBe(false);
  });

  it("rejects stored source fields and preserves the last safe title when a link is pasted into the wrong box", () => {
    const items = browser();
    const editor = createTrackDraft(seat);
    editor.setValue(track);
    const safe = items.get(trackKey);
    editor.setValue({ ...track, name: song.url });
    expect(editor.snapshot().status).toBe("failed");
    expect(items.get(trackKey)).toBe(safe);
    writeLocalDraft(trackKey, { ...track, url: song.url });
    expect(createTrackDraft(seat).snapshot()).toMatchObject({ status: "conflict", value: blank });
  });

  it("checks for another tab before adding and leaves a later draft intact after success", () => {
    const items = browser();
    writeLocalDraft(trackKey, track);
    const first = createTrackDraft(seat);
    const second = createTrackDraft(seat);
    const submitted = first.snapshot();
    expect(first.review(submitted)).toBe(true);
    const newer = { ...track, name: "Dawn chorus" };
    writeLocalDraft(trackKey, newer);
    expect(second.review(second.snapshot())).toBe(false);
    expect(second.discard(blank, second.snapshot())).toBe(false);
    expect(first.reset(blank, submitted)).toBe(false);
    expect(first.snapshot().value).toEqual(blank);
    expect(JSON.parse(items.get(trackKey)!).value).toEqual(newer);
  });
});

describe("private sound edits", () => {
  it("resolves each repeated playlist step to the first file, excluding built-in sounds", () => {
    browser();
    const draft = localDraftKeyForSeat("audio-playlist", seat)!;
    const builtIn = { ...song, url: tableSoundUrl("harp"), name: "Built in" };
    const other = { ...song, id: "other", name: "Bells" };
    writeLocalDraft(draft, { value: { ...list, trackIds: [song.id, other.id, song.id] } });
    const editor = render(seat, [builtIn, song, other, { ...song, name: "Later" }]);
    expect(editor).toMatch(/1\. Local score.*2\. Bells.*3\. Local score/);
    expect(editor).not.toMatch(/disabled=""[^>]*>Save playlist/);
    const missing = render(seat, [builtIn, other]);
    expect(missing).toMatch(/1\. Missing track.*2\. Bells.*3\. Missing track/);
    expect(missing).toMatch(/disabled=""[^>]*>Save playlist/);
  });

  it("keeps incomplete edits while refusing invalid IDs, embedded addresses and playback settings", () => {
    expect(cueInput({ ...cue, name: "", mix: {} })).toBe(true);
    expect(playlistInput({ ...list, name: "", trackIds: [] })).toBe(true);
    for (const invalid of [null, { ...cue, playing: true }, { ...cue, weather: { kind: "storm", intensity: 200 } },
      { ...cue, mix: { music: { ref: song.url, volume: .5 } } }, { ...cue, mix: { music: { ref: song.id, volume: 1, url: song.url } } },
      { ...cue, name: "X".repeat(61) }, { ...cue, destinationId: "../private" },
    ]) expect(cueInput(invalid)).toBe(false);
    for (const invalid of [undefined, { ...list, next: 1 }, { ...list, trackIds: [song.url] }, { ...list, url: song.url }]) {
      expect(playlistInput(invalid)).toBe(false);
    }
    expect(validAudioEdit({ value: cue }, cueInput)).toBe(true);
    expect(validAudioEdit({ value: { ...cue, id: "a" }, base: { ...cue, id: "b" } }, cueInput)).toBe(false);
  });

  it("recovers both editors only for the original membership and remembers the selected tool", () => {
    const items = browser();
    writeLocalDraft(editKey, { value: cue });
    writeLocalDraft(localDraftKeyForSeat("audio-playlist", seat)!, { value: list });
    const tab = devicePreferenceKeyForSeat("soundboard", seat)!;
    items.set(tab, JSON.stringify("Playlists"));
    const html = render();
    expect(html).toContain('value="Inn at dusk"');
    expect(html).toContain('value="Side B"');
    expect(html).toContain('aria-pressed="true">Playlists');
    expect(html.match(/Draft restored from this device/g)).toHaveLength(2);
    expect(JSON.stringify([...items])).not.toMatch(/https:|Local score|playing|startedAt/);
    for (const other of [{ ...seat, id: "reissued" }, { ...seat, active: false }, { ...seat, createdAt: "later" }]) {
      expect(render(other)).not.toMatch(/Inn at dusk|Side B/);
    }
  });

  it("offers a copy instead of overwriting a changed or removed original", () => {
    browser();
    const base = { ...cue, id: "old" };
    writeLocalDraft(editKey, { base, value: { ...base, name: "Edits" } });
    expect(originalChanged(base, [base])).toBe(false);
    expect(render()).toContain("Save cue as copy");
    rememberAudio(key, { cues: [{ ...base, name: "Edited elsewhere" }], playlists: [] });
    expect(render()).toContain("Save cue as copy");
    expect(render()).not.toContain("Delete cue");
    rememberAudio(key, { cues: [base], playlists: [] });
    expect(render()).not.toContain("Save cue as copy");
  });

  it("keeps a later tab's library if a pending playlist command returns late", () => {
    const items = browser();
    const baseline = { cues: [], playlists: [] };
    const current = { ...baseline, cues: [{ ...cue, id: "a" }] };
    expect(saveAudioDesk(key, baseline, current)).toEqual({ status: "saved", desk: current });
    expect(saveAudioDesk(key, baseline, { ...baseline, playlists: [{ ...list, id: "b" }] }))
      .toEqual({ status: "conflict", desk: current });
    expect(JSON.parse(items.get(key)!)).toEqual(current);
  });

  it("keeps a recovery draft on quota failure and allows session use if no draft could be stored", () => {
    const items = browser();
    writeLocalDraft(editKey, { value: cue });
    const failed = vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("quota"); });
    const baseline = { cues: [], playlists: [] };
    const next = { ...baseline, cues: [{ ...cue, id: "a" }] };
    expect(saveAudioDesk(key, baseline, next, editKey)).toEqual({ status: "failed", desk: baseline });
    expect(items.get(editKey)).toContain("Inn at dusk");
    items.clear();
    expect(saveAudioDesk(key, baseline, next, editKey)).toEqual({ status: "temporary", desk: next });
    failed.mockRestore();
  });

  it("lets the GM browse while retaining a private playlist and resumes the same edit", () => {
    const items = browser();
    const scope = localDraftKeyForSeat("audio-playlist", seat)!;
    writeLocalDraft(scope, { value: list });
    const original = items.get(scope);
    steps(scope, playlistInput,
      (editor) => editor.back(),
      (editor) => {
        expect(editor.value).toBeUndefined();
        expect(editor.discard).toBeUndefined();
        expect(items.get(scope)).toBe(original);
        editor.resume!();
      },
      (editor) => {
        expect(editor.value).toEqual(list);
        expect(items.get(scope)).toBe(original);
        editor.discard!();
      },
      (editor) => {
        expect(editor.value).toBeUndefined();
        expect(items.has(scope)).toBe(false);
      },
    );
  });

  it("keeps cue edits after a blocked discard and clears them only after retry", () => {
    const items = browser();
    writeLocalDraft(editKey, { value: cue });
    const original = items.get(editKey);
    vi.spyOn(localStorage, "removeItem").mockImplementationOnce(() => { throw new Error("blocked"); });
    steps(editKey, cueInput,
      (editor) => editor.discard!(),
      (editor) => {
        expect(editor.status).toBe("failed");
        expect(editor.value).toEqual(cue);
        expect(items.get(editKey)).toEqual(original);
        editor.back();
      },
      (editor) => {
        expect(editor.value).toBeUndefined();
        expect(items.get(editKey)).toEqual(original);
        editor.resume!();
      },
      (editor) => {
        expect(editor.value).toEqual(cue);
        editor.discard!();
      },
      (editor) => {
        expect(editor.value).toBeUndefined();
        expect(editor.status).toBe("idle");
        expect(items.has(editKey)).toBe(false);
      },
    );
  });

  it("retries only draft cleanup after saving a playlist", () => {
    const items = browser();
    const playlistKey = localDraftKeyForSeat("audio-playlist", seat)!;
    writeLocalDraft(playlistKey, { value: list });
    const next = { cues: [], playlists: [{ ...list, id: "new" }] };
    const writes = vi.spyOn(localStorage, "setItem");
    vi.spyOn(localStorage, "removeItem").mockImplementationOnce(() => { throw new Error("blocked"); });
    steps(playlistKey, playlistInput,
      (editor) => {
        expect(saveAudioDesk(key, { cues: [], playlists: [] }, next, editor.draftKey).status).toBe("saved");
        editor.finish("saved");
      },
      (editor) => {
        expect(editor.value).toBeUndefined();
        expect(editor.cleanup?.change).toBe("saved");
        expect(items.has(playlistKey)).toBe(true);
        editor.cleanup!.retry!();
      },
      (editor) => {
        expect(editor.cleanup).toBeUndefined();
        expect(items.has(playlistKey)).toBe(false);
        expect(JSON.parse(items.get(key)!)).toEqual(next);
        expect(writes).toHaveBeenCalledOnce();
      },
    );
  });

  it("does not clear another tab's draft when retrying after a cue removal", () => {
    const items = browser();
    const base = { ...cue, id: "old" };
    writeLocalDraft(editKey, { value: base, base });
    vi.spyOn(localStorage, "removeItem").mockImplementationOnce(() => { throw new Error("blocked"); });
    steps(editKey, cueInput,
      (editor) => editor.finish("removed"),
      (editor) => {
        writeLocalDraft(editKey, { value: { ...cue, name: "Other tab" } });
        editor.cleanup!.retry!();
      },
      (editor) => {
        expect(editor.cleanup?.change).toBe("removed");
        expect(editor.cleanup?.retry).toBeUndefined();
        expect(items.get(editKey)).toContain("Other tab");
      },
    );
  });

  it("invalidates the cleanup action as soon as a new edit replaces the completed draft", () => {
    const items = browser();
    writeLocalDraft(editKey, { value: cue });
    vi.spyOn(localStorage, "removeItem").mockImplementationOnce(() => { throw new Error("blocked"); });
    let retry: (() => void) | undefined;
    steps(editKey, cueInput,
      (editor) => editor.finish("saved"),
      (editor) => {
        retry = editor.cleanup!.retry;
        editor.update({ ...cue, name: "Another tune" });
      },
      (editor) => {
        expect(editor.cleanup).toBeUndefined();
        retry!();
      },
      (editor) => {
        expect(editor.value?.name).toBe("Another tune");
        expect(items.get(editKey)).toContain("Another tune");
      },
    );
  });
});
