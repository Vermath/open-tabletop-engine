import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { browserUuid } from "./browser-uuid.js";
import { newCreationKey, validCreationKey } from "./creation-receipt.js";
import { noteId } from "./personal-notebook.js";
import { newMutationAttemptKey } from "./shared-mutation.js";
import { useTableAction } from "./table-tools-action.js";
import { useAppendMutations } from "./use-append-mutations.js";

const post = vi.hoisted(() => vi.fn());
vi.mock("./api.js", () => ({ apiPost: post, apiGet: vi.fn(), ApiError: class extends Error {} }));

afterEach(() => {
  vi.unstubAllGlobals();
  post.mockReset();
});

describe("browser UUIDs", () => {
  it("prefers the platform UUID implementation when available", () => {
    const id = "00112233-4455-4677-8899-aabbccddeeff";
    const getRandomValues = vi.fn();
    vi.stubGlobal("crypto", { randomUUID: () => id, getRandomValues });
    expect(browserUuid()).toBe(id);
    expect(getRandomValues).not.toHaveBeenCalled();
  });

  it("sets only the version and variant bits in 16 secure random bytes", () => {
    const getRandomValues = vi.fn((bytes: Uint8Array) => {
      bytes.set([0, 1, 2, 3, 4, 5, 0xf6, 7, 0xf8, 9, 10, 11, 12, 13, 14, 15]);
      return bytes;
    });
    vi.stubGlobal("crypto", { getRandomValues });
    expect(browserUuid()).toBe("00010203-0405-4607-b809-0a0b0c0d0e0f");
    expect(getRandomValues).toHaveBeenCalledOnce();
    expect(getRandomValues.mock.calls[0]![0]).toHaveLength(16);
  });

  it("declines to invent IDs when secure randomness is unavailable", () => {
    vi.stubGlobal("crypto", undefined);
    expect(browserUuid).toThrow("Web Crypto");
    vi.stubGlobal("crypto", { getRandomValues: () => { throw new Error("entropy unavailable"); } });
    expect(newCreationKey).toThrow("entropy unavailable");
  });

  it("creates valid notes and receipts and preserves retry keys on an HTTP table", async () => {
    let seed = 0;
    vi.stubGlobal("crypto", { getRandomValues: (bytes: Uint8Array) => bytes.fill(seed++) });
    expect(validCreationKey(newCreationKey())).toBe(true);
    expect(noteId()).toBe("01010101-0101-4101-8101-010101010101");
    expect(newMutationAttemptKey("edit")).toBe("edit:02020202-0202-4202-8202-020202020202");

    let append!: ReturnType<typeof useAppendMutations>;
    let tools!: ReturnType<typeof useTableAction>;
    function Hooks() {
      append = useAppendMutations();
      tools = useTableAction("campaign", vi.fn());
      return null;
    }
    renderToStaticMarkup(<Hooks />);
    const begin = () => append.beginAppendMutation("roll", { formula: "1d20" });
    const first = begin();
    expect(first.idempotencyKey).toBe("append:03030303-0303-4303-8303-030303030303");
    expect(begin()).toBe(first);
    append.completeAppendMutation("roll", first);
    expect(begin().idempotencyKey).not.toBe(first.idempotencyKey);
    const invite = () => append.beginAppendMutation("accept", { password: "temporary" });
    const original = invite();
    const unrelated = begin();
    append.discardAppendMutation("accept");
    expect(invite().idempotencyKey).not.toBe(original.idempotencyKey);
    expect(begin()).toBe(unrelated);

    post.mockRejectedValueOnce(new Error("response lost")).mockResolvedValue({});
    const send = () => tools.send({ action: "pause.request" });
    expect(await send()).toBe(false);
    expect(await send()).toBe(true);
    expect(await send()).toBe(true);
    const keys = post.mock.calls.map(([, , options]) => options.idempotencyKey);
    expect(validCreationKey("create:" + keys[0])).toBe(true);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });
});
