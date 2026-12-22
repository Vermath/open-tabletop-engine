import type { ContentImportBatch } from "@open-tabletop/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo, Snapshot } from "./api.js";
import { adapterDefaults, afterImportPreview, emptyImportDraft, importEntry, queueImportEntry, storedImportDraft, validImportDraft } from "./content-import-draft.js";
import { contentImportActions } from "./content-import-workspace.js";
import { localDraftKeyForSeat } from "./table-seat.js";
import { createDeviceDraft } from "./use-device-draft.js";

const post = vi.hoisted(() => vi.fn());
const analyze = vi.hoisted(() => vi.fn());
vi.mock("./api.js", () => ({ getSessionTransportEpoch: () => 1, apiPost: post, apiDelete: post, apiAnalyzePdfContentImport: analyze }));
vi.mock("./content-import-panel.js", () => ({ ContentImportPanel: () => null }));
afterEach(() => { vi.unstubAllGlobals(); post.mockReset(); });

const seat = {
  id: "seat", userId: "gm", user: { id: "gm" }, campaignId: "c", active: true, createdAt: "now", role: "gm",
  permissions: ["campaign.update"],
} as CampaignMemberInfo;
const row = { ...emptyImportDraft(), name: " Lantern ", body: "Burns blue." };

describe("content import drafts", () => {
  it("saves the visible batch together, discards hidden structured fields and isolates a reissued seat", () => {
    const data = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: {
      getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    } });
    const open = (member = seat) => createDeviceDraft(localDraftKeyForSeat("content-import", member), emptyImportDraft, validImportDraft, storedImportDraft);
    const editor = open();
    const withExtras = { ...row, sourceUrl: "private", data: { secret: "hidden" }, file: "private" };
    editor.setValue({ ...withExtras, queued: [withExtras] });
    expect(open().snapshot()).toMatchObject({ status: "restored", value: { name: row.name, queued: [importEntry(row)] } });
    expect([...data.values()].join()).not.toMatch(/hidden|private|sourceUrl|file/);
    expect(open({ ...seat, id: "new" }).snapshot().value).toEqual(emptyImportDraft());
    const older = open();
    editor.setValue({ ...row, name: "Updated" });
    older.setValue(queueImportEntry(row));
    expect(older.snapshot().status).toBe("conflict");
    expect(open().snapshot().value.name).toBe("Updated");
  });

  it("rejects malformed saved drafts and only consumes what the GM previewed", () => {
    const queued = queueImportEntry(row);
    expect(validImportDraft(queued)).toBe(true);
    expect(validImportDraft({ ...queued, adapter: "unsupported" })).toBe(false);
    expect(validImportDraft({ ...queued, queued: [{ kind: "actor", name: 1 }] })).toBe(false);
    expect(storedImportDraft(afterImportPreview(queued, queued))).toBeUndefined();
    const later = { ...queued, name: "Edited after preview" };
    expect(afterImportPreview(later, queued)).toEqual({ ...later, queued: [] });
    expect(afterImportPreview(queueImportEntry(later), queued).queued).toEqual([importEntry(later)]);
    const pending = { ...queued, body: "Unfinished text" };
    expect(afterImportPreview(pending, pending)).toMatchObject({ body: pending.body, queued: [] });
    const csv = { ...queued, ...adapterDefaults("csv_items"), body: "Sword,steel" };
    expect(afterImportPreview(csv, csv).queued).toEqual([importEntry(row)]);
  });
});

function workspace() {
  const batch = { id: "b", updatedAt: "a", campaignId: "c", entities: [row], selectedEntityIds: ["i"], source: { sourceName: "Old" } } as unknown as ContentImportBatch;
  const snapshot = {
    membershipScope: { sessionEpoch: 1, campaignId: "c", userId: "gm" }, session: { user: { id: "gm" } },
    members: [seat], contentImports: [batch], campaigns: [{ id: "c", updatedAt: "a" }],
  } as unknown as Snapshot;
  const refresh = vi.fn(async () => snapshot);
  const report = vi.fn();
  const setStatus = vi.fn();
  const aiSignIn = vi.fn((_error: unknown, _resume: () => void) => false);
  const selection = { campaignId: "c", userId: "gm", sceneId: "first" };
  const completed = vi.fn();
  const actions = contentImportActions({
    campaignId: "c", currentUserId: "gm", sessionTransportEpoch: 1, seat, snapshotRef: { current: snapshot },
    realtimeSelectionRef: { current: selection }, refresh, setStatus, aiSignIn: { handle: aiSignIn },
    requests: { beginAppendMutation: vi.fn().mockReturnValue({ idempotencyKey: "test" }),
      completeAppendMutation: completed, workspaceRequestIsCurrent: () => true },
  }, report);
  return { actions, batch, snapshot, refresh, selection, report, setStatus, aiSignIn, completed };
}

describe("content import receipts", () => {
  it("refreshes the active scene on a confirmed preview and does not offer a second write if the read fails", async () => {
    const { actions, batch, refresh, selection, report } = workspace();
    post.mockImplementationOnce(async () => { selection.sceneId = "next"; return batch; });
    refresh.mockRejectedValueOnce(new Error("connection lost"));
    const accepted = vi.fn(() => { expect(refresh).not.toHaveBeenCalled(); });
    await actions.onPreview([row], {}, accepted);
    expect(accepted).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledWith("c", "next", { syncStatus: false });
    expect(report).toHaveBeenLastCalledWith(expect.stringContaining("Previewed 1 record. Reconnect"));
  });

  it("waits for a sign-in before analyzing a PDF, then analyzes it again as a new request", async () => {
    const { actions, batch, aiSignIn, completed, report } = workspace();
    const signedOut = new Error("Sign in");
    analyze.mockRejectedValueOnce(signedOut).mockResolvedValueOnce(batch);
    aiSignIn.mockReturnValueOnce(true);
    await actions.onAnalyzePdf(new File(["%PDF"], "vault.pdf"));
    expect(aiSignIn).toHaveBeenCalledWith(signedOut, expect.any(Function));
    expect(completed).toHaveBeenCalledOnce();
    expect(report).toHaveBeenLastCalledWith("Sign in to OpenAI to analyze this PDF");
    aiSignIn.mock.calls[0]![1]();
    await vi.waitFor(() => expect(report).toHaveBeenLastCalledWith("Previewed 1 PDF record"));
    analyze.mockRejectedValueOnce(new Error("Unreadable"));
    await expect(actions.onAnalyzePdf(new File([""], "vault.pdf"))).rejects.toThrow("Unreadable");
  });

  it("refuses to apply, delete or roll back an unseen revision", async () => {
    const { actions, batch, snapshot } = workspace();
    snapshot.contentImports = [{ ...batch, updatedAt: "b" }];
    for (const action of [actions.onApply, actions.onDelete, actions.onRollback]) {
      await expect(action(batch)).rejects.toThrow("batch changed");
    }
    expect(post).not.toHaveBeenCalled();
  });

  it("does not publish a prior seat’s result in the new workspace", async () => {
    const { actions, batch, refresh, snapshot, setStatus, report } = workspace();
    post.mockImplementationOnce(async () => { snapshot.members = [{ ...seat, id: "other" }]; return batch; });
    const accepted = vi.fn();
    await expect(actions.onPreview([row], {}, accepted)).rejects.toThrow("seat changed");
    expect(accepted).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(setStatus).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  });
});
