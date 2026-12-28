import { afterEach, describe, expect, it, vi } from "vitest";
import { registerWebMcp, webMcpHost } from "./webmcp.js";

const { post, epoch } = vi.hoisted(() => ({ post: vi.fn(), epoch: vi.fn(() => 7) }));
vi.mock("./api.js", () => ({ apiPost: post, getSessionTransportEpoch: epoch }));

const scope = { campaignId: "camp_demo", sessionId: "session", organizationId: "org", epoch: 7 };
const read = { name: "read_campaign", description: "Read", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } };
const write = { ...read, name: "post_chat_message", annotations: { readOnlyHint: false } };
type Host = NonNullable<ReturnType<typeof webMcpHost>>;
type Tool = Parameters<Host["manager"]["registerTool"]>[0];
const list = { result: { tools: [read, write] } };

afterEach(() => {
  vi.unstubAllGlobals();
  post.mockReset();
  epoch.mockReturnValue(7);
});

describe("WebMCP registration", () => {
  it("requires a top-level secure context, detects both generations and prefers toolManager", () => {
    const manager = { registerTool: vi.fn() };
    const win = { isSecureContext: false, top: {} as object, toolManager: manager };
    vi.stubGlobal("window", win);
    vi.stubGlobal("navigator", { modelContext: manager });
    expect(webMcpHost()).toBeUndefined();
    win.isSecureContext = true;
    expect(webMcpHost()).toBeUndefined();
    win.top = win;
    expect(webMcpHost()).toEqual({ manager, modern: true });
    Reflect.deleteProperty(win, "toolManager");
    expect(webMcpHost()).toEqual({ manager, modern: false });
  });

  it("pins the verified session, isolates the campaign, and removes only its own legacy tools", async () => {
    const tools = new Map<string, Tool>();
    const unregisterTool = vi.fn();
    const changed = vi.fn();
    const status = vi.fn();
    post.mockResolvedValueOnce(list);
    const stop = registerWebMcp({ modern: false, manager: {
      registerTool(tool) { tools.set(tool.name, tool); }, unregisterTool,
    } }, scope, changed, status);
    await vi.waitFor(() => expect(status).toHaveBeenCalledWith(2));
    const tool = tools.get("otte_post_chat_message")!;
    expect(tools.get("otte_read_campaign")).toMatchObject({ inputSchema: read.inputSchema, annotations: { readOnlyHint: true } });
    expect((await tool.execute({ campaignId: "other" })).isError).toBe(true);
    expect(post).toHaveBeenCalledTimes(1);
    post.mockResolvedValueOnce({ result: { content: [], isError: false } });
    await tool.execute({ body: { body: "Hello" } });
    expect(post.mock.calls[1]?.[1]).toMatchObject({ method: "tools/call", params: {
      campaignId: "camp_demo", name: "post_chat_message", _meta: { "otte/sessionId": "session", "otte/organizationId": "org" },
    } });
    expect(changed).toHaveBeenCalledOnce();
    epoch.mockReturnValue(8);
    expect((await tool.execute({})).isError).toBe(true);
    stop();
    expect(unregisterTool.mock.calls).toEqual([["otte_read_campaign"], ["otte_post_chat_message"]]);
    await expect(tool.execute({})).rejects.toMatchObject({ name: "AbortError" });
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("forwards cancellation, ignores late results and describes consequential actions", async () => {
    const tools: Tool[] = [];
    let ready: Promise<unknown> | undefined;
    const changed = vi.fn();
    post.mockResolvedValueOnce(list);
    const stop = registerWebMcp({ modern: true, manager: {
      async registerTool(tool) { tools.push(tool); },
      waitForToolsUntil(promise) { ready = promise; },
    } }, scope, changed, vi.fn());
    await ready;
    expect(tools[1]!.naturalLanguageProperties).toMatchObject({
      annotations: { outputTrustHint: "untrusted", effectHint: "consequential" }, outputSchema: { type: "object" },
    });
    const controller = new AbortController();
    post.mockResolvedValueOnce({ result: { content: [] } });
    const pending = tools[1]!.execute({}, { signal: controller.signal });
    controller.abort();
    expect(post.mock.calls[1]?.[2].signal.aborted).toBe(true);
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(changed).not.toHaveBeenCalled();
    stop();
  });

  it("cleans up partial registration without clearing another provider's context", async () => {
    const unregisterTool = vi.fn();
    const status = vi.fn();
    post.mockResolvedValueOnce(list);
    registerWebMcp({ modern: false, manager: {
      registerTool(tool) { if (tool.name.endsWith(write.name)) throw new Error("conflicting tool"); },
      unregisterTool,
    } }, scope, vi.fn(), status);
    await vi.waitFor(() => expect(status).toHaveBeenCalledWith(null));
    expect(unregisterTool.mock.calls).toEqual([["otte_read_campaign"]]);
  });
});
