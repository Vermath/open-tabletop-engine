import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emptyState, type Campaign, type EngineState } from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CoalescedStateWriter, FileStateStore } from "./store.js";

const fsMock = vi.hoisted(() => ({
  failNextRename: undefined as Error | undefined,
  renameCalls: [] as Array<[string, string]>
}));

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    renameSync: (oldPath: string, newPath: string) => {
      fsMock.renameCalls.push([oldPath, newPath]);
      const error = fsMock.failNextRename;
      fsMock.failNextRename = undefined;
      if (error) throw error;
      actual.renameSync(oldPath, newPath);
    }
  };
});

describe("FileStateStore", () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "otte-file-store-"));
    fsMock.failNextRename = undefined;
    fsMock.renameCalls = [];
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(directory, { recursive: true, force: true });
  });

  it("retires a writer even when its last flush fails", () => {
    const write = vi.fn(() => { throw new Error("terminal write"); });
    const writer = new CoalescedStateWriter(write);
    writer.save();
    expect(() => writer.close()).toThrow("terminal write");
    // Only invoke the store's own registered flush, never unrelated exit hooks.
    const flush = process.listeners("beforeExit").find((listener) => listener.name === "flushRegisteredStores");
    expect(flush).toBeDefined();
    flush!.call(process, 0);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("saves state to disk and loads it in a new store instance", () => {
    const filePath = join(directory, "state.json");
    const store = new FileStateStore(filePath, { seedDemo: false });
    store.state = stateWithCampaign("camp_saved", "Saved Campaign");

    store.save();
    store.flush();

    const persisted = new FileStateStore(filePath, { seedDemo: false });
    expect(persisted.state.campaigns).toEqual([expect.objectContaining({ id: "camp_saved", name: "Saved Campaign" })]);
    expect(readdirSync(directory).filter((fileName) => fileName.includes(".tmp"))).toEqual([]);
    expect(existsSync(filePath)).toBe(true);
  });


  it("coalesces writes and flushes after the debounce window", () => {
    vi.useFakeTimers();
    const filePath = join(directory, "state.json");
    const store = new FileStateStore(filePath, { seedDemo: false });
    store.state = stateWithCampaign("camp_debounced", "Debounced Campaign");

    store.save();

    let persisted = JSON.parse(readFileSync(filePath, "utf8")) as EngineState;
    expect(persisted.campaigns).toEqual([]);
    vi.advanceTimersByTime(35);
    persisted = JSON.parse(readFileSync(filePath, "utf8")) as EngineState;
    expect(persisted.campaigns).toEqual([expect.objectContaining({ id: "camp_debounced" })]);
  });

  it("flush forces a pending write to disk synchronously", () => {
    const filePath = join(directory, "state.json");
    const store = new FileStateStore(filePath, { seedDemo: false });
    store.state = stateWithCampaign("camp_flushed", "Flushed Campaign");

    store.save();
    store.flush();

    const persisted = new FileStateStore(filePath, { seedDemo: false });
    expect(persisted.state.campaigns).toEqual([expect.objectContaining({ id: "camp_flushed" })]);
  });

  it("close flushes a pending write", () => {
    const filePath = join(directory, "state.json");
    const store = new FileStateStore(filePath, { seedDemo: false });
    store.state = stateWithCampaign("camp_closed", "Closed Campaign");

    store.save();
    store.close();

    const persisted = new FileStateStore(filePath, { seedDemo: false });
    expect(persisted.state.campaigns).toEqual([expect.objectContaining({ id: "camp_closed" })]);
  });

  it("restores the last durable file state and discards a pending mutation", () => {
    const filePath = join(directory, "state.json");
    const store = new FileStateStore(filePath, { seedDemo: false });
    store.state = stateWithCampaign("camp_durable", "Durable Campaign");
    store.save();
    store.flush();

    store.state.campaigns[0]!.name = "Uncommitted Campaign";
    store.save();
    store.restoreDurableState();

    expect(store.state.campaigns[0]!.name).toBe("Durable Campaign");
    store.flush();
    const persisted = new FileStateStore(filePath, { seedDemo: false });
    expect(persisted.state.campaigns[0]!.name).toBe("Durable Campaign");
  });

  it("preserves existing state and retries the pending write after replacement fails", () => {
    const filePath = join(directory, "state.json");
    writeFileSync(filePath, JSON.stringify(stateWithCampaign("camp_existing", "Existing Campaign"), null, 2));
    const store = new FileStateStore(filePath, { seedDemo: false });
    store.state = stateWithCampaign("camp_replacement", "Replacement Campaign");
    const renameError = new Error("rename failed");
    fsMock.failNextRename = renameError;

    expect(() => {
      store.save();
      store.flush();
    }).toThrow(renameError);

    const persisted = JSON.parse(readFileSync(filePath, "utf8")) as EngineState;
    expect(persisted.campaigns).toEqual([expect.objectContaining({ id: "camp_existing" })]);
    expect(fsMock.renameCalls).toHaveLength(1);
    expect(readdirSync(directory).filter((fileName) => fileName.includes(".tmp"))).toEqual([]);
    expect(existsSync(filePath)).toBe(true);

    store.flush();

    const retried = JSON.parse(readFileSync(filePath, "utf8")) as EngineState;
    expect(retried.campaigns).toEqual([expect.objectContaining({ id: "camp_replacement" })]);
    expect(fsMock.renameCalls).toHaveLength(2);
  });
});

function stateWithCampaign(id: string, name: string): EngineState {
  const state = emptyState();
  state.campaigns.push(campaign(id, name));
  return state;
}

function campaign(id: string, name: string): Campaign {
  const timestamp = "2026-06-11T00:00:00.000Z";
  return {
    id,
    organizationId: "org_test",
    ownerUserId: "usr_test",
    name,
    description: "",
    defaultSystemId: "generic-fantasy",
    visibility: "private",
    createdAt: timestamp,
    updatedAt: timestamp
  };
}
