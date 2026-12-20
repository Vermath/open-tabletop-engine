import { afterEach, describe, expect, it, vi } from "vitest";
import { inspectSiteStorage, requestSiteStorage, siteStorage } from "./site-storage.js";

afterEach(() => vi.unstubAllGlobals());

describe("browser storage retention", () => {
  it("never prompts during a read, including repeated checks", async () => {
    const storage = { persisted: vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true), persist: vi.fn() };
    expect(await inspectSiteStorage(storage)).toBe("standard");
    expect(await inspectSiteStorage(storage)).toBe("protected");
    expect(storage.persist).not.toHaveBeenCalled();
  });

  it("accepts browser decisions without claiming protection on errors", async () => {
    const storage = {
      persisted: vi.fn().mockRejectedValue(new Error("Unavailable")),
      persist: vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true).mockRejectedValue(new Error("Blocked")),
    };
    expect(await requestSiteStorage(storage)).toBe("declined");
    expect(await requestSiteStorage(storage)).toBe("protected");
    expect(await requestSiteStorage(storage)).toBe("unavailable");
    expect(await inspectSiteStorage(storage)).toBe("unavailable");
  });

  it("does not require a storage manager or a readable navigator", async () => {
    vi.stubGlobal("navigator", {});
    expect(siteStorage()).toBeUndefined();
    expect(await inspectSiteStorage()).toBe("unsupported");
    vi.stubGlobal("navigator", { get storage() { throw new DOMException("Blocked", "SecurityError"); } });
    expect(await requestSiteStorage()).toBe("unsupported");
  });
});
