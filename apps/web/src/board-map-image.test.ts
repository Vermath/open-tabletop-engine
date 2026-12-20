import { afterEach, describe, expect, it, vi } from "vitest";
import { mapCrossOrigin, watchBoardImage, type BoardBitmap } from "./board-map-image.js";

const api = "https://table.test";
const filter = "saturate(0.94) contrast(0.96) brightness(0.9)";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function prepare(options: { src?: string; filter?: string; blocked?: boolean } = {}) {
  const image = Object.assign(new EventTarget(), {
    src: options.src ?? api + "/map", complete: true, naturalWidth: 1200, naturalHeight: 800
  }) as HTMLImageElement;
  const raw = { width: 1200, close: vi.fn() };
  const postMessage = vi.fn();
  const terminate = vi.fn();
  let worker: { onmessage?: (event: { data: BoardBitmap }) => void } | undefined;
  vi.stubGlobal("Worker", class {
    onmessage?: (event: { data: BoardBitmap }) => void;
    constructor() {
      if (options.blocked) throw new Error("worker blocked");
      worker = this;
    }
    postMessage = postMessage;
    terminate = terminate;
  });
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("location", { origin: api });
  vi.stubGlobal("createImageBitmap", async () => raw);
  vi.stubGlobal("OffscreenCanvas", class {});
  vi.stubGlobal("getComputedStyle", () => ({ filter: options.filter ?? filter }));
  const pinned: { current: BoardBitmap | null } = { current: null };
  const dispose = watchBoardImage(image, pinned, vi.fn());
  image.dispatchEvent(new Event("load"));
  await Promise.resolve();
  const bitmap = { close: vi.fn() } as unknown as ImageBitmap;
  const deliver = () => worker?.onmessage?.({ data: { bitmap, filter } });
  return { raw, bitmap, postMessage, terminate, deliver, pinned, dispose };
}

describe("board map colours", () => {
  it("only opts the configured asset route into credentialed CORS", () => {
    const path = "/api/v1/assets/map/blob?expires=123";
    expect(mapCrossOrigin(api + path, api + "/")).toBe("use-credentials");
    expect(mapCrossOrigin(api + ".example" + path, api)).toBeUndefined();
    expect(mapCrossOrigin(api + "/external", api)).toBeUndefined();
    expect(mapCrossOrigin(path, "")).toBeUndefined();
    expect(mapCrossOrigin("blob:" + api + path, api)).toBeUndefined();
  });

  it.each([{ filter: "blur(2px)" }, { src: api + ".external/map" }, { blocked: true }])(
    "retains the decoded source if it cannot be prepared (%j)", async (options) => {
      const map = await prepare(options);
      expect(map.pinned.current?.bitmap).toBe(map.raw);
      expect(map.postMessage).not.toHaveBeenCalled();
      map.dispose();
      expect(map.raw.close).toHaveBeenCalledOnce();
    }
  );

  it("transfers a single bitmap, releases the worker, then releases the result at teardown", async () => {
    const map = await prepare();
    expect(map.postMessage).toHaveBeenCalledWith({ bitmap: map.raw, filter }, [map.raw]);
    expect(map.pinned.current).toBeNull();
    map.deliver();
    expect(map.pinned.current).toEqual({ bitmap: map.bitmap, filter });
    expect(map.terminate).toHaveBeenCalledOnce();
    map.dispose();
    expect(map.terminate).toHaveBeenCalledOnce();
    expect(map.bitmap.close).toHaveBeenCalledOnce();
  });

  it.each(["timeout", "map switch"])("discards a late worker message after %s", async (reason) => {
    vi.useFakeTimers();
    const map = await prepare();
    if (reason === "timeout") vi.advanceTimersByTime(16_000);
    else map.dispose();
    expect(map.terminate).toHaveBeenCalledOnce();
    map.deliver();
    expect(map.pinned.current).toBeNull();
    expect(map.bitmap.close).toHaveBeenCalledOnce();
    map.dispose();
  });
});
