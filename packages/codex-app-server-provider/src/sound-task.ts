const maxWaitMs = 120_000;
const minimumWaitMs = 5_000;
const maxChecks = maxWaitMs / minimumWaitMs;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Only the advertised companion of the original generator may retrieve its result. */
function resultTool(generator: string, tools: Record<string, unknown>): string | undefined {
  const match = /^([a-zA-Z0-9_-]+_)?generate_audio$/.exec(generator);
  if (!match) return;
  const name = (match[1] ?? "") + "get_audio_result";
  const tool = tools[name];
  if (!record(tool) || tool.name !== name || !record(tool.inputSchema)) return;
  const { type, properties, required } = tool.inputSchema;
  if (type !== "object" || !record(properties) || !record(properties.task_id) || properties.task_id.type !== "string"
    || !Array.isArray(required) || required.length !== 1 || required[0] !== "task_id") return;
  return name;
}

/** Receipts are data. Never parse a tool name, task ID, URL or instruction out of free text. */
export async function soundContent(input: {
  result: unknown;
  generator: string;
  tools: Record<string, unknown>;
  signal: AbortSignal;
  wait(ms: number): Promise<void>;
  lookup(tool: string, taskId: string): Promise<unknown>;
}): Promise<unknown[]> {
  let result = input.result;
  let taskId: string | undefined;
  let remainingMs = maxWaitMs;
  for (let checks = 0; ; checks++) {
    input.signal.throwIfAborted();
    if (!record(result) || result.isError || !Array.isArray(result.content)) throw new Error("Codex Sound generation failed.");
    const receipt = result.structuredContent;
    if (receipt != null && !record(receipt)) throw new Error("Codex Sound returned unreadable task metadata.");
    if (receipt?.error || receipt?.error_code) throw new Error("Codex Sound generation failed.");
    if (taskId && receipt?.task_id !== undefined && receipt.task_id !== taskId) {
      throw new Error("Codex Sound returned a different task.");
    }
    if (receipt?.status === undefined || receipt.status === "completed") return result.content;
    if (receipt.status !== "pending" || typeof receipt.task_id !== "string" || !/^audiogen_[0-9a-f]{32}$/.test(receipt.task_id)) {
      throw new Error("Codex Sound did not return a usable pending task receipt.");
    }
    taskId ??= receipt.task_id;
    const tool = resultTool(input.generator, input.tools);
    if (!tool) throw new Error("Codex Sound did not advertise a compatible result lookup.");
    const retry = receipt.retry_after_seconds;
    if (retry !== undefined && (typeof retry !== "number" || !Number.isFinite(retry) || retry <= 0)) {
      throw new Error("Codex Sound returned an invalid wait interval.");
    }
    const waitMs = Math.max(minimumWaitMs, Math.ceil((retry ?? 0) * 1_000));
    if (checks >= maxChecks || waitMs > remainingMs) throw new Error("Codex Sound is still pending at the polling limit.");
    remainingMs -= waitMs;
    await input.wait(waitMs);
    input.signal.throwIfAborted();
    try {
      result = await input.lookup(tool, taskId);
    } catch {
      input.signal.throwIfAborted();
      throw new Error("Codex Sound could not confirm completion.");
    }
  }
}
