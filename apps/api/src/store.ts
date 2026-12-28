import { readStoredScene, sceneForStorage } from "./scene-history-storage.js";
import { randomUUID } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { emptyState, normalizeEngineState, seedState, type EngineState } from "@open-tabletop/core";
import { assertDeclarativeSystemState, assertDeclarativeSystemStateCandidate, DeclarativeSystemStateError } from "./declarative-system-state.js";

export interface StateStore {
  state: EngineState;
  save(): void;
  flush?(): void;
  replace(state: EngineState, options?: { flush?: boolean }): void;
  /** Restore the last successfully persisted state without serializing a request-wide clone. */
  restoreDurableState?(): void;
  readiness?(): { ok: boolean; reason?: string } | Promise<{ ok: boolean; reason?: string }>;
}

// The startup failure path, Fastify close hook and runtime shutdown can
// all reach the same owned store. A failed terminal flush is still a close.
export function createStoreDisposer(store: { close(): void }): () => void {
  let released = false;
  return () => {
    if (released) return;
    released = true;
    store.close();
  };
}

export interface StoreSeedOptions {
  seedDemo?: boolean;
}

// Only the first app opening an untouched seed may install the bundled art.
// An imported or reopened campaign can have the same IDs and timestamps.
// A save before the app starts also makes this an existing campaign.
const freshDemoStates = new WeakSet<EngineState>();

export function createDemoState(): EngineState {
  const state = seedState();
  freshDemoStates.add(state);
  return state;
}

export function claimFreshDemoState(state: EngineState): boolean {
  return freshDemoStates.delete(state);
}

export function demoSeedEnabled(options: StoreSeedOptions = {}): boolean {
  if (options.seedDemo !== undefined) return options.seedDemo;
  const value = process.env.OTTE_DEMO_SEED?.trim().toLowerCase();
  if (value && ["0", "false", "no", "off"].includes(value)) return false;
  if (value && ["1", "true", "yes", "on"].includes(value)) return true;
  return process.env.NODE_ENV !== "production";
}

export class CoalescedStateWriter {
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly unregisterShutdownFlush: () => void;

  constructor(private readonly writeNow: () => void, private readonly delayMs = 35) {
    this.unregisterShutdownFlush = registerShutdownFlush(this);
  }

  save(): void {
    this.dirty = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      // A throw here would be an uncaught exception in timer context and
      // crash the process. Retry I/O failures later; schema failures restore
      // accepted state and must never leave an invalid candidate pending.
      try {
        this.flush();
      } catch (error) {
        this.dirty = !(error instanceof DeclarativeSystemStateError);
        console.error(this.dirty ? "Deferred state flush failed; will retry on next save or flush" : "Invalid declarative state discarded", error);
      }
    }, this.delayMs);
    this.timer.unref?.();
  }

  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    if (!this.dirty) return;
    try {
      this.writeNow();
      this.dirty = false;
    } catch (error) {
      // Retry pending state after transient I/O failure. Invalid declarative
      // candidates have already been restored and must be discarded.
      this.dirty = !(error instanceof DeclarativeSystemStateError);
      throw error;
    }
  }

  close(): void {
    try {
      this.flush();
    } finally {
      // A terminal write failure must not keep the closed database alive
      // or make a process exit handler try to write to it again.
      this.unregisterShutdownFlush();
    }
  }

  discard(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.dirty = false;
  }
}

function fileContents(state: EngineState): string {
  return JSON.stringify({ ...state, scenes: state.scenes.map(sceneForStorage) }, null, 2);
}

function fileState(contents: string): EngineState {
  const state = JSON.parse(contents) as EngineState;
  if (Array.isArray(state.scenes)) state.scenes.forEach(readStoredScene);
  return state;
}

export class FileStateStore implements StateStore {
  state: EngineState;
  private readonly writer: CoalescedStateWriter;
  private acceptedState: EngineState;
  private acceptedContents: string;

  constructor(private readonly filePath = resolve(process.cwd(), "storage", "state.json"), private readonly options: StoreSeedOptions = {}) {
    this.state = this.load();
    assertDeclarativeSystemState(this.state);
    this.acceptedContents = fileContents(this.state);
    this.acceptedState = fileState(this.acceptedContents);
    this.writer = new CoalescedStateWriter(() => this.writeNow());
  }

  save(): void {
    freshDemoStates.delete(this.state);
    this.writer.save();
  }

  flush(): void {
    this.writer.flush();
  }

  replace(state: EngineState, options: { flush?: boolean } = {}): void {
    this.state = normalizeEngineState(state);
    this.save();
    if (options.flush !== false) this.flush();
  }

  restoreDurableState(): void {
    this.writer.discard();
    this.state = fileState(this.acceptedContents);
  }

  close(): void {
    this.writer.close();
  }

  private writeNow(): void {
    // Reuse the one complete file serialization for validation and rollback.
    try {
      assertDeclarativeSystemStateCandidate(this.acceptedState, this.state);
    } catch (error) {
      if (error instanceof DeclarativeSystemStateError) this.restoreDurableState();
      throw error;
    }
    const contents = fileContents(this.state);
    writeStateFile(this.filePath, contents);
    this.acceptedContents = contents;
    this.acceptedState = fileState(contents);
  }

  private load(): EngineState {
    if (!existsSync(this.filePath)) {
      const seeded = demoSeedEnabled(this.options) ? createDemoState() : emptyState();
      assertDeclarativeSystemState(seeded);
      writeStateFile(this.filePath, JSON.stringify(seeded, null, 2));
      return seeded;
    }
    const parsed = fileState(readFileSync(this.filePath, "utf8"));
    return normalizeEngineState(parsed);
  }
}

export class MemoryStateStore implements StateStore {
  state: EngineState;
  private acceptedState: EngineState;
  private dirty = false;

  constructor(state?: EngineState) {
    this.state = normalizeEngineState(state ?? seedState());
    if (state === undefined) freshDemoStates.add(this.state);
    assertDeclarativeSystemState(this.state);
    this.acceptedState = structuredClone(this.state);
  }

  save(): void {
    freshDemoStates.delete(this.state);
    this.dirty = true;
  }

  flush(): void {
    if (!this.dirty) return;
    try {
      assertDeclarativeSystemStateCandidate(this.acceptedState, this.state);
      this.acceptedState = structuredClone(this.state);
      this.dirty = false;
    } catch (error) {
      if (error instanceof DeclarativeSystemStateError) this.restoreDurableState();
      throw error;
    }
  }

  replace(state: EngineState, options: { flush?: boolean } = {}): void {
    this.state = normalizeEngineState(state);
    this.save();
    if (options.flush !== false) this.flush();
  }

  restoreDurableState(): void {
    this.dirty = false;
    this.state = structuredClone(this.acceptedState);
  }
}

function writeStateFile(filePath: string, contents: string): void {
  const directory = dirname(filePath);
  mkdirSync(directory, { recursive: true });
  const tempPath = join(directory, `.${basename(filePath)}.${process.pid}.${Date.now()}.${randomUUID()}.tmp`);
  let fileDescriptor: number | undefined;

  try {
    // An atomic rename installs the temporary file's permissions. Keep the
    // replacement private from creation and honor stricter owner permissions.
    const current = statSync(filePath, { throwIfNoEntry: false });
    const mode = current && current.uid === process.geteuid?.() ? current.mode & 0o600 : 0o600;
    fileDescriptor = openSync(tempPath, "wx", mode);
    writeFileSync(fileDescriptor, contents, "utf8");
    fsyncSync(fileDescriptor);
    closeSync(fileDescriptor);
    fileDescriptor = undefined;
    renameSync(tempPath, filePath);
    fsyncDirectoryBestEffort(directory);
  } catch (error) {
    if (fileDescriptor !== undefined) {
      try {
        closeSync(fileDescriptor);
      } catch {
        // Preserve the original write or replace error.
      }
    }
    rmSync(tempPath, { force: true });
    throw error;
  }
}

function fsyncDirectoryBestEffort(directory: string): void {
  let directoryDescriptor: number | undefined;
  try {
    directoryDescriptor = openSync(directory, "r");
    fsyncSync(directoryDescriptor);
  } catch {
    // Directory fsync is not available on all platforms, especially Windows.
  } finally {
    if (directoryDescriptor !== undefined) {
      try {
        closeSync(directoryDescriptor);
      } catch {
        // Directory fsync is best-effort only.
      }
    }
  }
}

const shutdownFlushStores = new Set<{ flush(): void }>();
let shutdownFlushInstalled = false;

function registerShutdownFlush(store: { flush(): void }): () => void {
  shutdownFlushStores.add(store);
  if (!shutdownFlushInstalled) {
    shutdownFlushInstalled = true;
    process.on("beforeExit", flushRegisteredStores);
    process.on("exit", flushRegisteredStores);
  }
  return () => {
    shutdownFlushStores.delete(store);
  };
}

function flushRegisteredStores(): void {
  for (const store of shutdownFlushStores) {
    store.flush();
  }
}
