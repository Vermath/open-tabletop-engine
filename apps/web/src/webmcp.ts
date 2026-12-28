import { apiPost, getSessionTransportEpoch } from "./api.js";

type Fields = Record<string, unknown>;
interface Tool {
  name: string;
  description: string;
  inputSchema: Fields;
  annotations?: { readOnlyHint?: boolean };
}
interface ToolResult {
  content: Array<{ type: "text"; text: string }>;
  structuredContent?: Fields;
  isError?: boolean;
}
interface Registration {
  name: string;
  execute(input: Fields, options?: { signal?: AbortSignal }): Promise<ToolResult>;
  naturalLanguageProperties?: Fields;
  description?: string;
  inputSchema?: Fields;
  annotations?: Fields;
}
interface Manager {
  registerTool(tool: Registration, options: { signal: AbortSignal }): void | Promise<void>;
  unregisterTool?(name: string): void;
  waitForToolsUntil?(ready: Promise<unknown>): void;
}
export interface WebMcpScope {
  campaignId: string;
  organizationId: string;
  administration?: "workspace" | "server";
  sessionId: string;
  epoch: number;
}

export function webMcpHost() {
  if (typeof window === "undefined" || !window.isSecureContext || window.top !== window) return;
  const manager = (window as Window & { toolManager?: Manager }).toolManager;
  if (manager?.registerTool) return { manager, modern: true };
  const navigatorHost = (navigator as Navigator & { modelContext?: Manager }).modelContext;
  if (navigatorHost?.registerTool) return { manager: navigatorHost, modern: false };
  const documentHost = (document as Document & { modelContext?: Manager }).modelContext;
  if (documentHost?.registerTool) return { manager: documentHost, modern: false };
}

function failure(text: string): ToolResult {
  return { isError: true, content: [{ type: "text", text }] };
}

async function rpc<T>(scope: WebMcpScope, method: string, params: Fields, signal: AbortSignal) {
  signal.throwIfAborted();
  if (scope.epoch !== getSessionTransportEpoch()) throw new Error("Sign-in changed.");
  const response = await apiPost<{ result?: T; error?: unknown }>("/api/v1/mcp", {
    jsonrpc: "2.0", id: crypto.randomUUID(), method,
    params: { ...params, campaignId: scope.campaignId, _meta: {
      "otte/sessionId": scope.sessionId, "otte/organizationId": scope.organizationId, "otte/administration": scope.administration,
    } },
  }, { signal });
  signal.throwIfAborted();
  if (scope.epoch !== getSessionTransportEpoch() || !response.result || response.error) throw new Error("MCP request failed.");
  return response.result;
}

// The registration signal removes tools in the current W3C draft. Earlier
// Chromium implementations also need explicit unregisterTool(name).
export function registerWebMcp(
  host: NonNullable<ReturnType<typeof webMcpHost>>, scope: WebMcpScope,
  onChange: () => void, onStatus: (count: number | null) => void,
) {
  const { manager, modern } = host;
  const controller = new AbortController();
  const { signal } = controller;
  const names = new Set<string>();
  function stop() {
    controller.abort();
    for (const name of names) {
      try { manager.unregisterTool?.(name); } catch { /* Removed by the signal. */ }
    }
    names.clear();
  }
  async function register() {
    const { tools } = await rpc<{ tools: Tool[] }>(scope, "tools/list", {}, signal);
    for (const tool of tools) {
      signal.throwIfAborted();
      const name = "otte_" + tool.name;
      const readOnly = tool.annotations?.readOnlyHint === true;
      const metadata = { description: tool.description, inputSchema: tool.inputSchema };
      const registration: Registration = {
        name,
        ...(modern ? {
          naturalLanguageProperties: {
            ...metadata, outputSchema: { type: "object" },
            annotations: { effectHint: readOnly ? "none" : "consequential", outputTrustHint: "untrusted", audienceHint: "user" },
          },
        } : { ...metadata, annotations: { readOnlyHint: readOnly } }),
        async execute(input = {}, options) {
          const active = options?.signal ? AbortSignal.any([signal, options.signal]) : signal;
          if (!input || typeof input !== "object" || Array.isArray(input) || "campaignId" in input) {
            return failure("Use the current table and the listed tool arguments.");
          }
          try {
            const result = await rpc<ToolResult>(scope, "tools/call", { name: tool.name, arguments: input }, active);
            if (!readOnly && !result.isError) onChange();
            return result;
          } catch {
            active.throwIfAborted();
            return failure("The table could not complete this request. Check your sign-in and current permissions. Verify any write before retrying.");
          }
        },
      };
      const registered = manager.registerTool(registration, { signal });
      if (!registered) names.add(name);
      else {
        await registered;
        signal.throwIfAborted();
        names.add(name);
      }
    }
    onStatus(names.size);
  }
  const ready = register().catch(() => {
    if (!signal.aborted) {
      stop();
      onStatus(null);
    }
  });
  try { manager.waitForToolsUntil?.(ready); }
  catch {
    stop();
    onStatus(null);
  }
  return stop;
}
