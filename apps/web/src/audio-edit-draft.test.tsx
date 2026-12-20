import type { AudioTrack } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import AudioCueDesk from "./audio-cue-desk.js";
import { cueFromPlayback, deskKey, rememberAudio, type Playlist, type TableCue } from "./audio-cues.js";
import { cueInput, originalChanged, playlistInput, saveAudioDesk, validAudioEdit } from "./audio-edit-draft.js";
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
  };
  vi.stubGlobal("window", { localStorage: store });
  vi.stubGlobal("localStorage", store);
  return items;
}
function render(deviceSeat = seat) {
  return renderToStaticMarkup(<AudioCueDesk deviceSeat={deviceSeat} storageKey={key} tracks={[song]} scenes={[]}
    canActivate busy={false} quiet={false} play={vi.fn()} toggle={vi.fn()} preview={vi.fn()} run={vi.fn()} endPreview={vi.fn()}>
    <span>File library</span>
  </AudioCueDesk>);
}
afterEach(() => vi.unstubAllGlobals());

describe("private sound edits", () => {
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
});
