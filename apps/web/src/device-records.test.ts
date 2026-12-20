import { describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { deskKey } from "./audio-cues.js";
import { palettePinKey } from "./command-palette.js";
import { readDeviceGroups, clearDeviceGroup, reviewedDeviceGroup } from "./device-records.js";
import { personalMacroKey } from "./dice-macro-state.js";
import { localDraftKey } from "./local-draft-storage.js";
import { cameraLink } from "./map-camera.js";
import { hotbarStoragePrefix } from "./personal-hotbar-state.js";
import { notebookKey, offlineNotebookPointer } from "./offline-notebook.js";
import { sessionOnlyMarker } from "./personal-notebook-store.js";
import { tableStorageKey } from "./table-path.js";
import { catchUpKey } from "./table-catch-up-position.js";
import { devicePreferenceKeyForSeat, localDraftKeyForSeat } from "./table-seat.js";

const seat = { id: "u", user: { id: "a:b" }, userId: "a:b", role: "gm", active: true, campaignId: "c:d", createdAt: "now" } as CampaignMemberInfo;
const apiBase = "https://table.example.test";
function browser(entries: string[]) {
  const data = new Map(entries.map((key) => [key, "†"]));
  const storage = {
    get length() { return data.size; },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    removeItem: vi.fn((key: string) => { data.delete(key); }),
  };
  return { data, storage };
}

describe("reviewing this seat's device data", () => {
  it("includes a player author's draft in Unsent drafts without clearing any previous seat", () => {
    const player: CampaignMemberInfo = { ...seat, role: "player", updatedAt: "issued", permissions: ["campaign.read", "journal.create"] };
    const current = localDraftKeyForSeat("journal-create", player, "author", player.updatedAt)!;
    const previous = localDraftKeyForSeat("journal-create", { ...player, id: "old" }, "author", player.updatedAt)!;
    const { storage, data } = browser([current, previous]);
    const groups = readDeviceGroups(player, apiBase, storage);
    expect(groups).toMatchObject([{ category: "drafts", copies: [{ key: current }] }]);
    clearDeviceGroup(groups[0]!, storage);
    expect([...data.keys()]).toEqual([previous]);
  });

  it("groups only this seat’s known keys without reading other groups, users, servers, roles or tokens", () => {
    const { campaignId, userId } = seat;
    const notes = notebookKey(seat);
    const draft = localDraftKeyForSeat("chat", seat)!;
    const scene = { id: "hall", width: 20, height: 20 };
    const keep = [
      "otte:sessionTransport", "otte:sessionToken", "unrelated", "/t/tbl_other:" + notes, "otte:notebook",
      notebookKey({ ...seat, userId: "b" }), notebookKey({ ...seat, role: "player" }),
      localDraftKeyForSeat("chat", { ...seat, id: "rejoined" })!,
      devicePreferenceKeyForSeat("call-mix", { ...seat, role: "player" }, "person")!,
      catchUpKey({ ...seat, id: "rejoined" }),
      localDraftKeyForSeat("chat", { ...seat, createdAt: "now2" })!,
      localDraftKey("handout", campaignId, userId + ":x", "new"),
      cameraLink("other", campaignId, userId).storageKey(scene),
      hotbarStoragePrefix(apiBase, userId, campaignId + "a") + "1",
    ];
    const remove = [
      notes, draft, localDraftKey("handout", campaignId, userId, "new"), catchUpKey(seat),
      cameraLink(apiBase, campaignId, userId).storageKey(scene),
      devicePreferenceKeyForSeat("camera", seat, scene.id)!, localDraftKeyForSeat("dice", seat)!,
      hotbarStoragePrefix(apiBase, userId, campaignId) + "page:Social:0",
      tableStorageKey(palettePinKey(campaignId, userId)), personalMacroKey(apiBase, campaignId, userId),
      deskKey(campaignId, userId) + ":listen",
      devicePreferenceKeyForSeat("call-push", seat)!, devicePreferenceKeyForSeat("call-mix", seat, "person:gm")!,
    ];
    const { storage, data } = browser([...keep, ...remove]);
    expect(readDeviceGroups({ ...seat, active: false }, apiBase, storage)).toEqual([]);
    const groups = readDeviceGroups(seat, apiBase, storage);
    expect(storage.getItem.mock.calls.flat()).toEqual(remove);
    expect(groups.map(({ category }) => category)).toEqual(["notebook", "drafts", "settings", "views", "shortcuts", "macros", "audio"]);
    expect(groups.find(({ category }) => category === "audio")?.copies.map(({ key }) => key)).toEqual(remove.slice(-3));
    expect(groups.reduce((total, group) => total + group.size, 0)).toBe(3 * remove.length);
    for (const group of groups) clearDeviceGroup(group, storage);
    expect([...data.keys()]).toEqual(keep);
  });

  it("only removes the offline shortcut for the notebook being cleared and detects ignored deletes", () => {
    const notes = notebookKey(seat);
    const { data, storage } = browser([notes]);
    data.set(offlineNotebookPointer, notes);
    const group = readDeviceGroups(seat, apiBase, storage)[0]!;
    expect(() => clearDeviceGroup(group, { ...storage, removeItem() {} })).toThrow("offline shortcut");
    expect(data.get(notes)).toBe(group.copies[0]!.content);
    clearDeviceGroup(group, storage);
    expect(data.size).toBe(0);
    data.set(notes, group.copies[0]!.content);
    const other = notebookKey({ ...seat, campaignId: "other" });
    data.set(offlineNotebookPointer, other);
    expect(() => clearDeviceGroup(group, { ...storage, removeItem() {} })).toThrow("did not clear");
    clearDeviceGroup(group, storage);
    expect(data.get(offlineNotebookPointer)).toBe(other);
  });

  it("checks for new or missing drafts before clearing and permits reordered records", () => {
    const first = localDraftKeyForSeat("scene", seat, "vault")!;
    const second = localDraftKeyForSeat("chat", seat)!;
    const { storage, data } = browser([first]);
    const read = () => readDeviceGroups(seat, apiBase, storage);
    const initial = read()[0]!;
    data.set(second, "Later work");
    expect(() => reviewedDeviceGroup(read(), initial)).toThrow("changed");
    const review = read()[0]!;
    data.delete(first);
    expect(() => reviewedDeviceGroup(read(), review)).toThrow("changed");
    data.set(first, "Different draft");
    expect(() => reviewedDeviceGroup(read(), review)).toThrow("changed");
    data.set(first, initial.copies[0]!.content);
    expect(reviewedDeviceGroup(read(), review)).toEqual(read()[0]);
    expect(() => reviewedDeviceGroup([], review)).toThrow("changed");
    expect(storage.removeItem).not.toHaveBeenCalled();
  });

  it("reports only the verified removals if storage fails partway through", () => {
    const first = localDraftKeyForSeat("scene", seat, "vault")!;
    const second = localDraftKeyForSeat("chat", seat)!;
    const notes = notebookKey(seat);
    const { storage, data } = browser([first, second, notes]);
    const drafts = readDeviceGroups(seat, apiBase, storage).find(group => group.category === "drafts")!;
    const removed = vi.fn();
    storage.removeItem.mockImplementation(key => { if (key === first) data.delete(key); });
    expect(() => clearDeviceGroup(drafts, storage, removed)).toThrow("did not clear");
    expect(removed.mock.calls).toEqual([[first]]);
    expect([...data.keys()]).toEqual([second, notes]);
  });

  it("respects a temporary notebook and stops before clearing a stale draft group", () => {
    const first = localDraftKeyForSeat("scene", seat, "vault")!;
    const second = localDraftKeyForSeat("chat", seat)!;
    const { storage, data } = browser([first, second]);
    data.set(notebookKey(seat), sessionOnlyMarker);
    const groups = readDeviceGroups(seat, apiBase, storage);
    expect(groups).toHaveLength(1);
    data.set(second, "New work");
    expect(() => clearDeviceGroup(groups[0]!, storage)).toThrow("changed");
    expect(storage.removeItem).not.toHaveBeenCalled();
    expect(data.get(second)).toBe("New work");
    clearDeviceGroup(readDeviceGroups(seat, apiBase, storage)[0]!, storage);
    expect(data.get(notebookKey(seat))).toBe(sessionOnlyMarker);
  });
});
