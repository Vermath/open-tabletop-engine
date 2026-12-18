import { chmodSync, existsSync, mkdtempSync, openSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seedState } from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SqliteStateStore } from "./sqlite-store.js";
import { FileStateStore } from "./store.js";

// A restrictive test runner umask can hide a permissive creation request.
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return { ...fs, openSync: vi.fn(fs.openSync) };
});

describe.skipIf(process.platform === "win32")("private state files", () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "otte-private-state-"));
    vi.mocked(openSync).mockClear();
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it("keeps JSON private across atomic saves and preserves a stricter owner mode", () => {
    const path = join(directory, "state.json");
    const store = new FileStateStore(path, { seedDemo: false });
    const user = seedState().users[0]!;
    try {
      expect(openSync).toHaveBeenCalledWith(expect.stringContaining(".state.json."), "wx", 0o600);
      expect(statSync(path).mode & 0o077).toBe(0);
      chmodSync(path, 0o644);
      store.state.users.push(user);
      store.save();
      store.flush();
      expect(statSync(path).mode & 0o777).toBe(0o600);
      chmodSync(path, 0o400);
      store.state.users[0]!.displayName = "Edited locally";
      store.save();
      store.flush();
      expect(statSync(path).mode & 0o777).toBe(0o400);
    } finally {
      store.close();
    }
    const reopened = new FileStateStore(path, { seedDemo: false });
    try {
      expect(reopened.state.users[0]?.displayName).toBe("Edited locally");
    } finally {
      reopened.close();
    }
  });

  it("creates SQLite and its journal privately and respects the mode of an existing database", () => {
    const path = join(directory, "state.sqlite");
    const store = new SqliteStateStore(path, { seedDemo: false });
    try {
      expect(openSync).toHaveBeenCalledWith(path, "wx", 0o600);
      for (const file of [path, path + "-wal", path + "-shm"]) {
        if (existsSync(file)) expect(statSync(file).mode & 0o077).toBe(0);
      }
      store.state.users.push(seedState().users[0]!);
      store.save();
      store.flush();
    } finally {
      store.close();
    }
    chmodSync(path, 0o640);
    const reopened = new SqliteStateStore(path, { seedDemo: false });
    try {
      expect(reopened.state.users).toHaveLength(1);
      expect(statSync(path).mode & 0o777).toBe(0o640);
    } finally {
      reopened.close();
    }
  });

  it("leaves in-memory database names to SQLite", () => {
    const store = new SqliteStateStore(":memory:", { seedDemo: false });
    try {
      expect(openSync).not.toHaveBeenCalledWith(":memory:", "wx", expect.any(Number));
      expect(store.readiness().ok).toBe(true);
    } finally {
      store.close();
    }
  });
});
