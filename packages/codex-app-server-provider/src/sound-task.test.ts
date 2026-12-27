import { describe, expect, it, vi } from "vitest";
import { soundContent } from "./sound-task.js";

const task_id = "audiogen_" + "a".repeat(32);
const pending = { status: "pending", task_id };
const schema = { type: "object", required: ["task_id"], properties: { task_id: { type: "string" } } };
const tool = { name: "get_audio_result", inputSchema: schema };

function fixture(structuredContent: unknown = pending) {
  const result = { content: [], structuredContent };
  return {
    result, generator: "generate_audio", tools: { get_audio_result: tool },
    signal: new AbortController().signal,
    wait: vi.fn(async (_ms: number) => {}),
    lookup: vi.fn(async (_tool: string, _id: string): Promise<unknown> => result),
  };
}

describe("Codex Sound task receipts", () => {
  it("rejects unconfirmed, failed, malformed and unrelated receipts before any lookup", async () => {
    for (const structuredContent of [
      "pending", { status: "pending" }, { status: "failed", task_id }, { status: "blocked", task_id },
      { status: "unconfirmed", task_id }, { ...pending, task_id: "https://example.invalid" },
      { ...pending, task_id: "other_" + "a".repeat(32) }, { ...pending, task_id: task_id + "!" },
      { ...pending, error_code: "blocked" }, { ...pending, retry_after_seconds: -1 },
      { ...pending, retry_after_seconds: "5" }, { ...pending, retry_after_seconds: Infinity },
      { ...pending, retry_after_seconds: 121 },
    ]) {
      const input = fixture(structuredContent);
      await expect(soundContent(input)).rejects.toThrow("Codex Sound");
      expect(input.wait).not.toHaveBeenCalled();
      expect(input.lookup).not.toHaveBeenCalled();
    }
    const input = fixture();
    await expect(soundContent({ ...input, result: { ...input.result, isError: true } })).rejects.toThrow("failed");
    expect(input.lookup).not.toHaveBeenCalled();
  });

  it("requires a matching advertised name and a schema accepting only task_id as required input", async () => {
    for (const [generator, advertised] of [
      ["sound_generate_audio", tool], ["generate_other", tool],
      ["generate_audio", undefined], ["generate_audio", { ...tool, name: "get_other_result" }],
      ["generate_audio", { ...tool, inputSchema: { ...schema, required: [] } }],
      ["generate_audio", { ...tool, inputSchema: { ...schema, required: ["task_id", "other"] } }],
      ["generate_audio", { ...tool, inputSchema: { ...schema, properties: { task_id: { type: "number" } } } }],
    ] as const) {
      const input = fixture();
      await expect(soundContent({ ...input, generator, tools: { get_audio_result: advertised } })).rejects.toThrow("compatible result lookup");
      expect(input.wait).not.toHaveBeenCalled();
      expect(input.lookup).not.toHaveBeenCalled();
    }
  });

  it("never switches tasks or resumes an unconfirmed task after a lookup", async () => {
    const changed = "audiogen_" + "b".repeat(32);
    for (const structuredContent of [
      { ...pending, task_id: changed }, { status: "completed", task_id: changed },
      { status: "pending" }, { status: "failed", task_id },
    ]) {
      const input = fixture();
      input.lookup.mockResolvedValue({ content: [], structuredContent });
      await expect(soundContent(input)).rejects.toThrow("Codex Sound");
      expect(input.lookup).toHaveBeenCalledExactlyOnceWith("get_audio_result", task_id);
    }
    const input = fixture();
    input.lookup.mockRejectedValue(new Error("private account data"));
    await expect(soundContent(input)).rejects.toThrow(/^Codex Sound could not confirm completion\.$/);
    expect(input.lookup).toHaveBeenCalledOnce();
  });

  it.each([[0.25, 24], [60, 2]])("bounds repeated lookups with a %s second wait hint", async (retry_after_seconds, checks) => {
    const input = fixture({ ...pending, retry_after_seconds });
    await expect(soundContent(input)).rejects.toThrow("polling limit");
    expect(input.lookup).toHaveBeenCalledTimes(checks);
    expect(input.wait.mock.calls.reduce((sum, [ms]) => sum + ms, 0)).toBe(120_000);
  });

  it("drops a completed result if a cancellation arrives during lookup", async () => {
    const controller = new AbortController();
    const input = fixture();
    input.lookup.mockImplementationOnce(async () => {
      controller.abort();
      return { content: [], structuredContent: { status: "completed", task_id } };
    });
    await expect(soundContent({ ...input, signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(input.lookup).toHaveBeenCalledOnce();
  });
});
