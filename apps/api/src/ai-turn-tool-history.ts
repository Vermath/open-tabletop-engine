import { type AiThread, type AiToolCall, createTimestamped } from "@open-tabletop/core";
import { resolveAiToolCall } from "./ai-threads.js";
import { hashStableJson, stableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";

interface ToolReceipt {
  toolName: string;
  input: unknown;
  appliedOutput?: unknown;
}

/** Match host callbacks to provider events for a single turn. The provider
 * can echo, reorder, or drop lifecycle events after a write has committed. */
export class AiTurnToolHistory {
  private readonly pending = new Map<AiToolCall, string | undefined>();
  private readonly receipts = new Map<string, ToolReceipt[]>();
  private readonly completed = new Set<string>();
  count = 0;

  start(call: AiToolCall): void {
    this.count++;
    this.pending.set(call, undefined);
  }

  completeLocally(call: AiToolCall, output: unknown): void {
    this.pending.delete(call);
    this.completed.add(hashStableJson([call.toolName, output]));
  }

  recordCallback(toolName: string, input: unknown, output: unknown, applied: boolean): void {
    const fingerprint = hashStableJson([toolName, output]);
    const queue = this.receipts.get(fingerprint) ?? [];
    queue.push({ toolName, input, appliedOutput: applied ? output : undefined });
    this.receipts.set(fingerprint, queue);
  }

  /** A duplicate completion must never consume the next same-name start. */
  takeCompletion(toolName: string, output: unknown): { started?: AiToolCall; input?: unknown } | undefined {
    const fingerprint = hashStableJson([toolName, output]);
    const queue = this.receipts.get(fingerprint);
    const receipt = queue?.shift();
    if (queue && !receipt) return undefined;
    const started = this.takeStart(toolName, receipt);
    if (!receipt && !started && this.completed.has(fingerprint)) return undefined;
    this.completed.add(fingerprint);
    if (receipt && !started) this.count++;
    return { started, input: receipt?.input };
  }

  // Without a callback, older providers identify a start by name alone.
  // Cache the input comparison only for calls that need disambiguation.
  private takeStart(toolName: string, receipt?: ToolReceipt): AiToolCall | undefined {
    let key: string | undefined;
    for (const [call, cached] of this.pending) {
      if (call.toolName !== toolName) continue;
      if (receipt && call.input !== receipt.input) {
        key ??= stableJson(receipt.input);
        const expected = cached ?? stableJson(call.input);
        if (cached === undefined) this.pending.set(call, expected);
        if (expected !== key) continue;
      }
      this.pending.delete(call);
      return call;
    }
    return undefined;
  }

  /** A dropped event must not leave an applied step marked as retryable. */
  flushApplied(store: StateStore, thread: AiThread): void {
    for (const queue of this.receipts.values()) {
      for (const receipt of queue) {
        const { toolName, input, appliedOutput: output } = receipt;
        if (output === undefined) continue;
        const started = this.takeStart(toolName, receipt);
        const persisted = started && store.state.aiToolCalls.find((call) => call.id === started.id);
        if (persisted) {
          resolveAiToolCall(persisted, { output, status: "completed" });
        } else {
          store.state.aiToolCalls.push(createTimestamped("tool", { threadId: thread.id, toolName, input, output, status: "completed" as const }));
          this.count++;
        }
      }
    }
    thread.toolCallCount = this.count;
    this.receipts.clear();
  }
}
