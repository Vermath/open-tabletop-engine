import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { offlineFiles, staticImports } from "../web-bundle.js";
import { canQueueFromSheet, clearOfflineSheet, isCurrentOfflineSheet, personalSheet, readOfflineSheet, reconcileOfflineSheet, saveOfflineSheet, type SheetSource } from "./offline-sheet.js";
import { loadOutbox, storeOutbox, type PendingPost } from "./table-outbox-store.js";
import { clearSession, storeSession, type CampaignMemberInfo, type SessionLoginInfo } from "./api.js";
import type { Actor } from "@open-tabletop/core";

const userId = "player";
const seat: CampaignMemberInfo = {
  id: "seat", active: true, userId, role: "player", campaignId: "table", permissions: ["campaign.read", "actor.read"],
  user: { id: userId, displayName: "Private alias", email: "owner@example.test" },
  createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-10-01T00:00:00.000Z",
};
const actor = {
  id: "pc", name: "Cass", campaignId: "table", ownerUserId: userId, type: "character",
  data: { privateNote: "Unpublished history" }, imageAssetId: "privileged-art", permissions: { gm: ["actor.update"] }
};
const source: SheetSource = {
  actor, userId, hp: { current: 0, max: 24 }, armor: 13, resources: ["Focus 3"], conditions: ["Prone"],
  stats: {
    abilities: [{ key: "might", label: "Might", score: 14, check: { rollId: "roll", formula: "1d20+2", advantageSources: ["gm trap"] } }],
    passives: [{ id: "sense", label: "Sense", value: 12 }], skills: [{ rollId: "dodge", label: "Dodge", formula: "1d20+3" }]
  }
};

describe("offline sheet lifecycle", () => {
  let local: Map<string, string>;
  beforeEach(() => {
    local = new Map([["otte:userId", userId], ["otte:sessionTransport", "cookie"]]);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => local.get(key) ?? null,
      setItem: (key: string, value: string) => local.set(key, value),
      removeItem: (key: string) => local.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("saves only the owned character's visible stats and roll formulas on request", () => {
    const copy = personalSheet(source)!;
    expect(readOfflineSheet()).toBeUndefined();
    expect(personalSheet({ ...source, userId: "gm" })).toBeUndefined();
    expect(personalSheet({ ...source, actor: { ...actor, type: "monster" } })).toBeUndefined();
    expect(saveOfflineSheet(copy)).toBe(true);
    expect(readOfflineSheet()).toEqual({
      userId, campaignId: "table", actorId: "pc", name: "Cass", savedAt: expect.any(Number),
      vitals: [
        { label: "Hit points", value: "0 / 24" }, { label: "Armor class", value: "13" },
        { label: "Sense", value: "12" }, { label: "Might", value: "14" }
      ],
      tags: ["Focus 3", "Prone"], rolls: [{ label: "Might check", formula: "1d20+2" }, { label: "Dodge", formula: "1d20+3" }]
    });
    expect(clearOfflineSheet()).toBe(true);
    expect(readOfflineSheet()).toBeUndefined();
  });

  it("protects a newer sheet from stale first saves, updates, replacements and removal", () => {
    const first = personalSheet(source)!;
    const second = { ...first, tags: ["Changed in another tab"] };
    const replacement = { ...first, actorId: "new", campaignId: "elsewhere" };
    expect(saveOfflineSheet(first)).toBe(true);
    expect(saveOfflineSheet(second, first)).toBe(true);
    // Same actor and timestamp. Comparing just the identity would lose this edit.
    expect(isCurrentOfflineSheet(first)).toBe(false);
    expect(isCurrentOfflineSheet(second)).toBe(true);
    expect(saveOfflineSheet(first)).toBe(false);
    expect(saveOfflineSheet(first, first)).toBe(false);
    expect(saveOfflineSheet(replacement, first)).toBe(false);
    expect(clearOfflineSheet(first)).toBe(false);
    expect(readOfflineSheet()).toEqual(second);
    expect(saveOfflineSheet(replacement, second)).toBe(true);
    expect(readOfflineSheet()).toEqual(replacement);
    expect(clearOfflineSheet(replacement)).toBe(true);
    expect(saveOfflineSheet(first, replacement)).toBe(false);
    expect(readOfflineSheet()).toBeUndefined();
  });

  it("binds new sheets to the active owner's seat and keeps unbound older copies readable", () => {
    const legacy = personalSheet(source)!;
    expect(saveOfflineSheet(legacy)).toBe(true);
    expect(readOfflineSheet()?.outboxSeat).toBeUndefined();
    const bound = personalSheet({ ...source, seat })!;
    expect(bound.outboxSeat).toBeTruthy();
    expect(JSON.stringify(bound)).not.toMatch(/Private alias|owner@example|campaign\.read/);
    expect(saveOfflineSheet(bound, legacy)).toBe(true);
    expect(readOfflineSheet()).toEqual(bound);
    expect(personalSheet({ ...source, seat: { ...seat, active: false } })).toBeUndefined();
    expect(personalSheet({ ...source, seat: { ...seat, campaignId: "other" } })).toBeUndefined();
    expect(personalSheet({ ...source, seat: { ...seat, userId: "other", user: { ...seat.user, id: "other" } } })).toBeUndefined();
    expect(saveOfflineSheet({ ...bound, outboxSeat: "" }, bound)).toBe(false);
    expect(saveOfflineSheet({ ...bound, campaignId: "other" }, bound)).toBe(false);
    expect(readOfflineSheet()).toEqual(bound);
  });

  function refresh(members: CampaignMemberInfo[], selected = "table") {
    reconcileOfflineSheet(userId, [{ id: "table" }, { id: "other" }], selected, [actor as unknown as Actor], members);
  }

  it.each([
    { ...seat, role: "assistant_gm" as const },
    { ...seat, id: "new" },
    { ...seat, createdAt: "2026-11-01T00:00:00.000Z" },
  ])("pauses a changed seat ($id, $role, $createdAt) until the owner explicitly updates the sheet", current => {
    const original = personalSheet({ ...source, seat })!;
    expect(saveOfflineSheet(original)).toBe(true);
    refresh([], "other");
    refresh([{ ...seat, updatedAt: "2026-11-01T00:00:00.000Z" }]);
    expect(canQueueFromSheet(original)).toBe(true);
    refresh([current]);
    const paused = readOfflineSheet()!;
    expect(paused).toEqual({ ...original, outboxPaused: true });
    expect(canQueueFromSheet(original)).toBe(false);
    expect(canQueueFromSheet(paused)).toBe(false);
    refresh([seat]);
    expect(readOfflineSheet()).toEqual(paused);
    const next = personalSheet({ ...source, seat: current })!;
    expect(saveOfflineSheet(next, original)).toBe(false);
    expect(saveOfflineSheet(next, paused)).toBe(true);
    expect(next.outboxSeat).not.toBe(original.outboxSeat);
    expect(canQueueFromSheet(next)).toBe(true);
  });

  it("keeps the reference readable without exposing or rerouting queued messages from the previous seat", async () => {
    const tab = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => tab.get(key) ?? null,
      setItem: (key: string, value: string) => tab.set(key, value),
    });
    const original = personalSheet({ ...source, seat })!;
    expect(saveOfflineSheet(original)).toBe(true);
    const post: PendingPost = {
      kind: "chat", userId, queuedAt: Date.now(), idempotencyKey: "append:chat:offline",
      data: { campaignId: "table", type: "whisper", body: "Earlier message", recipientUserIds: ["gm"], visibility: "whisper" },
    };
    expect(storeOutbox("table", userId, [post], original.outboxSeat)).toBe(true);
    const replacement = { ...seat, id: "replacement" };
    refresh([replacement]);
    let html = "";
    vi.stubGlobal("document", { documentElement: { dataset: {} }, querySelector: () => null, getElementById: () => ({}) });
    vi.stubGlobal("navigator", { onLine: false });
    vi.doMock("react-dom/client", () => ({
      createRoot: () => ({ render(element: ReactNode) { html = renderToStaticMarkup(element); } }),
    }));
    try { await import("./offline.js"); } finally { vi.doUnmock("react-dom/client"); }
    expect(document.documentElement.dataset.theme).toBe("midnight");
    expect(html).toContain("Outbox paused");
    expect(html).toContain("Cass");
    expect(html).toContain("1d20+2");
    expect(html).not.toMatch(/Earlier message|Message to everyone|Queue a public roll/);
    const next = personalSheet({ ...source, seat: replacement })!;
    expect(saveOfflineSheet(next, readOfflineSheet())).toBe(true);
    expect(loadOutbox("table", userId, next.outboxSeat)).toEqual([]);
    expect(loadOutbox("table", userId)).toEqual([]);
    expect(loadOutbox("table", userId, original.outboxSeat)).toEqual([post]);
  });

  it("keeps unbound sheets on the explicit review path and removes references after access loss", () => {
    const legacy = personalSheet(source)!;
    expect(saveOfflineSheet(legacy)).toBe(true);
    refresh([seat]);
    expect(readOfflineSheet()).toEqual(legacy);
    for (const members of [[], [{ ...seat, active: false }], [{ ...seat, permissions: ["campaign.read"] }]] as CampaignMemberInfo[][]) {
      expect(saveOfflineSheet(personalSheet({ ...source, seat })!, readOfflineSheet())).toBe(true);
      refresh(members);
      expect(readOfflineSheet()).toBeUndefined();
    }
  });

  it("discards an obsolete binding when the browser cannot persist a pause", () => {
    const original = personalSheet({ ...source, seat })!;
    expect(saveOfflineSheet(original)).toBe(true);
    vi.stubGlobal("localStorage", { ...localStorage, setItem() { throw new Error("Full"); } });
    refresh([{ ...seat, id: "replacement" }]);
    expect(readOfflineSheet()).toBeUndefined();
    expect(canQueueFromSheet(original)).toBe(false);
  });

  it("verifies writes and removals even when the browser silently ignores them", () => {
    const first = personalSheet(source)!;
    const newer = { ...first, name: "Revised" };
    expect(saveOfflineSheet(first)).toBe(true);
    vi.stubGlobal("localStorage", { ...localStorage, setItem() {}, removeItem() {} });
    expect(saveOfflineSheet(newer, first)).toBe(false);
    expect(clearOfflineSheet(first)).toBe(false);
    expect(clearOfflineSheet()).toBe(false);
    expect(readOfflineSheet()).toEqual(first);
  });

  it("requires the active user for a reviewed removal and still tries logout cleanup when reads are blocked", () => {
    const copy = personalSheet(source)!;
    expect(saveOfflineSheet(copy)).toBe(true);
    local.set("otte:userId", "someone-else");
    expect(isCurrentOfflineSheet(copy)).toBe(false);
    expect(clearOfflineSheet(copy)).toBe(false);
    expect(saveOfflineSheet({ ...copy, userId: "someone-else" }, copy)).toBe(false);
    expect(local.has("otte:offline-sheet:1")).toBe(true);
    vi.stubGlobal("localStorage", { ...localStorage, getItem() { throw new Error("blocked"); } });
    expect(isCurrentOfflineSheet(copy)).toBe(false);
    expect(clearOfflineSheet()).toBe(false); // Could not verify, but tried the removal.
    expect(local.has("otte:offline-sheet:1")).toBe(false);
  });

  it("removes saves on logout, account switch and loss of access without removing them for another table", () => {
    const copy = personalSheet(source)!;
    saveOfflineSheet(copy);
    const campaigns = [{ id: "table" }, { id: "other" }];
    reconcileOfflineSheet(userId, campaigns, "other", []);
    expect(readOfflineSheet()).toEqual(copy);
    reconcileOfflineSheet(userId, campaigns, "table", [{ ...actor, ownerUserId: "new" } as unknown as Actor]);
    expect(readOfflineSheet()).toBeUndefined();
    saveOfflineSheet(copy);
    reconcileOfflineSheet(userId, []);
    expect(readOfflineSheet()).toBeUndefined();
    saveOfflineSheet(copy);
    clearSession();
    expect(readOfflineSheet()).toBeUndefined();
    expect(saveOfflineSheet(copy)).toBe(false);
    storeSession({ user: { id: userId } } as SessionLoginInfo);
    saveOfflineSheet(copy);
    storeSession({ user: { id: "other" } } as SessionLoginInfo);
    expect(Array.from(local.values()).join(" ")).not.toContain("Cass");
    expect(saveOfflineSheet(copy)).toBe(false);
  });

  it("can still play when storage is unavailable, stale or malformed", () => {
    const copy = personalSheet(source)!;
    saveOfflineSheet(copy);
    local.set("otte:userId", "other");
    expect(readOfflineSheet()).toBeUndefined();
    local.set("otte:userId", userId);
    expect(readOfflineSheet()).toBeUndefined();
    local.set("otte:offline-sheet:1", JSON.stringify({ ...copy, rolls: [null] }));
    expect(readOfflineSheet()).toBeUndefined();
    local.set("otte:offline-sheet:1", "truncated {");
    expect(readOfflineSheet()).toBeUndefined();
    expect(saveOfflineSheet(copy)).toBe(true);
    vi.stubGlobal("localStorage", undefined);
    expect(saveOfflineSheet(copy)).toBe(false);
    expect(readOfflineSheet()).toBeUndefined();
    expect(clearOfflineSheet()).toBe(false);
  });
});

describe("offline entry graph", () => {
  it("follows only the static offline graph once and leaves chat, maps and app code out", () => {
    const chunks = [
      { type: "chunk", fileName: "assets/offline-a.js", imports: ["assets/shared.js"] },
      { type: "chunk", fileName: "assets/shared.js", imports: ["assets/offline-a.js"] },
      { type: "chunk", fileName: "assets/main.js", imports: ["assets/shared.js"] },
      { type: "asset", fileName: "assets/figtree-latin-abc.woff2" },
      { type: "asset", fileName: "assets/dice/asset.png" }
    ];
    const files = offlineFiles(chunks, '<script src="/assets/offline-a.js"></script><link href="/assets/offline.css"><img src="/api/map">');
    expect(files).toContain("assets/shared.js");
    expect(files).toContain("assets/offline.css");
    expect(files).toContain("assets/figtree-latin-abc.woff2");
    expect(files).toContain("assets/THIRD_PARTY_NOTICES.txt");
    expect(files).not.toContain("assets/main.js");
    expect(files).not.toContain("assets/dice/asset.png");
    expect(files).not.toContain("api/map");
    expect(staticImports(chunks, ["assets/offline-a.js", "assets/shared.js"])).toHaveLength(2);
    expect(() => offlineFiles(chunks, "Missing entry")).toThrow(/offline/);
  });
});
