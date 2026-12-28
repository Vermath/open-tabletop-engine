import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AiProviderRequest } from "@open-tabletop/ai-core";
import { describe, expect, it, vi } from "vitest";
import {
  CodexAppServerAuthRequiredError,
  CodexAppServerProvider,
  CodexAppServerWebSocketTransport,
  LoopbackCodexTransport,
  codexAppServerCommandCandidates,
  startLocalCodexAppServer,
  stopLocalCodexAppServers,
  type CodexAppServerStartDependencies,
  type CodexAppServerStartOptions
} from "./index";

const baseRequest: AiProviderRequest = {
  threadId: "thr_test",
  messages: [{ role: "user", content: "Generate a map asset for the active scene." }],
  context: {
    campaignId: "camp_demo",
    publicSummary: "The Ember Vault",
    gmSecrets: [],
    memory: [],
    scenes: [{ id: "scn_vault", name: "Vault Entry", active: true }]
  },
  tools: [
    {
      name: "generate_map_asset",
      description: "Generate a map image asset as a reviewable proposal.",
      requiredPermissions: ["ai.proposeChanges", "scene.update"],
      parameters: {
        type: "object",
        required: ["prompt", "name"],
        additionalProperties: false,
        properties: {
          prompt: { type: "string" },
          name: { type: "string" },
          sceneId: { type: "string" }
        }
      },
      async execute() {
        return { proposalId: "prop_map" };
      }
    }
  ]
};

it("loopback acts on the current request without repeating earlier tools or matching instructions", async () => {
  const transport = new LoopbackCodexTransport();
  const executeTool = vi.fn();
  const turn = (content: string, origin?: "board_check") => transport.request("turn/start", {
    messages: [
      { role: "system", content: "Use a proposal to create a scene and map." },
      { role: "user", content: "Roll dice and save a memory." },
      { role: "assistant", content: "I applied the proposal and saved a memory." },
      { role: "user", content, origin },
    ],
    tools: ["create_proposal", "draft_scene", "create_memory", "roll_dice"].map((name) => ({ name })),
    executeTool,
  });
  await turn("Thank you");
  await turn("Scene 'Bridge': no map has been painted", "board_check");
  expect(executeTool).not.toHaveBeenCalled();
  await turn("Make a prep proposal.");
  expect(executeTool).toHaveBeenCalledOnce();
  expect(executeTool).toHaveBeenCalledWith("create_proposal", expect.any(Object));
});

describe("CodexAppServerWebSocketTransport", () => {
  it("resolves local Windows Codex launcher aliases to cmd shims", () => {
    expect(codexAppServerCommandCandidates({ command: "codex", platform: "win32", env: { APPDATA: "C:\\Users\\treyg\\AppData\\Roaming" } })).toEqual([
      { command: "C:\\Users\\treyg\\AppData\\Roaming\\npm\\codex.cmd", shell: true },
      { command: "codex.cmd", shell: true },
      { command: "codex", shell: false }
    ]);
    expect(codexAppServerCommandCandidates({ platform: "linux", cwd: "/app", env: {} })).toEqual([
      { command: "/app/apps/api/node_modules/.bin/codex", shell: false },
      { command: "/app/node_modules/.bin/codex", shell: false },
      { command: "codex", shell: false }
    ]);
    expect(codexAppServerCommandCandidates({ command: "C:\\Tools\\codex.cmd", platform: "win32", env: {} })).toEqual([{ command: "C:\\Tools\\codex.cmd", shell: true }]);
  });

  it("bridges Codex dynamic tool requests into OpenTabletop provider events", async () => {
    let socket: FakeCodexSocket | undefined;
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://codex.test",
        requestTimeoutMs: 1000,
        turnTimeoutMs: 1000,
        webSocketFactory: () => {
          socket = new FakeCodexSocket();
          return socket;
        }
      })
    });

    const events = [];
    for await (const event of provider.stream(baseRequest)) events.push(event);

    expect(events).toEqual([
      { type: "reasoning.delta", delta: "Checking the active scene and available map tools.", summaryIndex: 0 },
      { type: "reasoning.completed", content: "Checked the active scene and selected a proposal-backed map tool." },
      {
        type: "tool.started",
        toolName: "generate_map_asset",
        input: { prompt: "ember vault tactical battlemap", name: "Ember Vault Map", sceneId: "scn_vault" }
      },
      { type: "message.completed", content: "The map request was handed to OpenTabletop." }
    ]);
    expect(socket?.sent.find((message) => message.method === "initialize")?.params).toMatchObject({
      capabilities: { experimentalApi: true }
    });
    const initializeParams = socket?.sent.find((message) => message.method === "initialize")?.params as { capabilities?: { optOutNotificationMethods?: string[] } } | undefined;
    const optOutMethods = initializeParams?.capabilities?.optOutNotificationMethods ?? [];
    expect(optOutMethods).not.toContain("item/reasoning/summaryTextDelta");
    expect(optOutMethods).toContain("item/reasoning/textDelta");
    expect(socket?.sent.find((message) => message.method === "thread/start")?.params).toMatchObject({
      baseInstructions: expect.stringContaining("create missing actor/token records"),
      isolatedDynamicTools: true,
      environments: [],
      approvalPolicy: "never",
      dynamicTools: [
        expect.objectContaining({
          name: "generate_map_asset",
          inputSchema: baseRequest.tools[0]!.parameters
        })
      ]
    });
    // The bundled app server rejects namespaces on isolated dynamic catalogs.
    const setup = socket?.sent.find((message) => message.method === "thread/start")?.params;
    expect(setup).not.toHaveProperty("dynamicTools.0.namespace");
    expect(socket?.toolResponse).toMatchObject({
      id: 1,
      result: {
        success: true,
        contentItems: [expect.objectContaining({ type: "inputText" })]
      }
    });
  });

  it("yields reasoning summary deltas before Codex turn completion", async () => {
    let socket: ReasoningBeforeCompletionCodexSocket | undefined;
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://codex.test",
        requestTimeoutMs: 1000,
        turnTimeoutMs: 1000,
        webSocketFactory: () => {
          socket = new ReasoningBeforeCompletionCodexSocket();
          return socket;
        }
      })
    });

    const iterator = provider.stream(baseRequest)[Symbol.asyncIterator]();
    const first = await iterator.next();
    expect(first).toEqual({
      done: false,
      value: { type: "reasoning.delta", delta: "Reviewing the requested scene setup.", summaryIndex: 0 }
    });
    expect(socket?.completed).toBe(false);

    const rest = [];
    for (let next = await iterator.next(); !next.done; next = await iterator.next()) rest.push(next.value);
    expect(socket?.completed).toBe(true);
    expect(rest).toEqual([{ type: "message.completed", content: "Scene setup finished." }]);
  });

  it("stops the app-server turn when a streaming consumer returns early", async () => {
    let socket: ReasoningBeforeCompletionCodexSocket | undefined;
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://codex.test",
        requestTimeoutMs: 1000,
        turnTimeoutMs: 1000,
        webSocketFactory: () => {
          socket = new ReasoningBeforeCompletionCodexSocket();
          return socket;
        }
      })
    });

    const iterator = provider.stream(baseRequest)[Symbol.asyncIterator]();
    await expect(iterator.next()).resolves.toMatchObject({ done: false, value: { type: "reasoning.delta" } });
    await iterator.return?.();

    expect(socket?.closed).toBe(true);
    expect(socket?.completed).toBe(false);
  });

  it("aborts a pending websocket connection even when provider timeouts are disabled", async () => {
    const abortController = new AbortController();
    let socket: NeverOpeningCodexSocket | undefined;
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://codex.test",
        requestTimeoutMs: 0,
        turnTimeoutMs: 0,
        webSocketFactory: () => {
          socket = new NeverOpeningCodexSocket();
          return socket;
        },
      }),
    });
    const iterator = provider.stream({ ...baseRequest, signal: abortController.signal })[Symbol.asyncIterator]();
    const next = iterator.next();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(socket).toBeDefined();
    abortController.abort();

    await expect(next).rejects.toMatchObject({ name: "AbortError" });
    expect(socket?.closed).toBe(true);
  });

  it("aborts a managed startup wait even when provider timeouts are disabled", async () => {
    const abortController = new AbortController();
    let starterSignal: AbortSignal | undefined;
    let starterCalled!: () => void;
    const started = new Promise<void>((resolve) => { starterCalled = resolve; });
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://127.0.0.1:4500",
        requestTimeoutMs: 0,
        turnTimeoutMs: 0,
        autoStart: true,
        appServerStarter: async (options) => {
          starterSignal = options.signal;
          starterCalled();
          await new Promise<void>(() => undefined);
        },
        webSocketFactory: () => new FailingCodexSocket("connection refused"),
      }),
    });
    const iterator = provider.stream({ ...baseRequest, signal: abortController.signal })[Symbol.asyncIterator]();
    const next = iterator.next();
    await started;

    abortController.abort();

    await expect(next).rejects.toMatchObject({ name: "AbortError" });
    expect(starterSignal?.aborted).toBe(true);
  });

  it("aborts the default managed startup, terminates its child, and permits a clean retry", async () => {
    const children: FakeCodexChildProcess[] = [];
    const fetchSignals: Array<AbortSignal | null | undefined> = [];
    const dependencies: CodexAppServerStartDependencies = {
      fetch: async (_input, init) => {
        fetchSignals.push(init?.signal);
        return new Response(null, { status: 503 });
      },
      spawn: (() => {
        const child = new FakeCodexChildProcess();
        children.push(child);
        return child;
      }) as unknown as CodexAppServerStartDependencies["spawn"]
    };
    const options = {
      url: "ws://127.0.0.1:45988",
      command: "C:\\fake\\codex.exe",
      timeoutMs: 0
    };

    const firstAbort = new AbortController();
    const first = startLocalCodexAppServer({ ...options, signal: firstAbort.signal }, dependencies);
    await waitUntil(() => children.length === 1);
    firstAbort.abort();

    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    expect(children[0]?.killed).toBe(true);

    const secondAbort = new AbortController();
    const second = startLocalCodexAppServer({ ...options, signal: secondAbort.signal }, dependencies);
    await waitUntil(() => children.length === 2);
    secondAbort.abort();

    await expect(second).rejects.toMatchObject({ name: "AbortError" });
    expect(children[1]?.killed).toBe(true);
    expect(fetchSignals.length).toBeGreaterThanOrEqual(4);
    expect(fetchSignals.every((signal) => signal instanceof AbortSignal)).toBe(true);
  });

  it("awaits Windows process-tree cleanup when an aborted shell child ignores graceful termination", async () => {
    const child = new FakeCodexChildProcess({ ignoreGracefulKill: true, pid: 45_991 });
    const processTreeTerminations: number[] = [];
    let spawnedWithShell: boolean | undefined;
    let cleanupCompleted = false;
    const abortController = new AbortController();
    const start = startLocalCodexAppServer(
      {
        url: "ws://127.0.0.1:45991",
        command: "C:\\fake\\codex.cmd",
        timeoutMs: 0,
        signal: abortController.signal
      },
      {
        platform: "win32",
        stopTimeoutMs: 0,
        forceKillTimeoutMs: 20,
        fetch: async () => new Response(null, { status: 503 }),
        spawn: ((_command: string, _args: readonly string[], options?: { shell?: boolean }) => {
          spawnedWithShell = options?.shell === true;
          return child;
        }) as unknown as CodexAppServerStartDependencies["spawn"],
        terminateWindowsProcessTree: async (pid) => {
          processTreeTerminations.push(pid);
          await new Promise((resolve) => setTimeout(resolve, 1));
          cleanupCompleted = true;
          throw Object.assign(new Error("process already exited"), { code: 128 });
        }
      }
    );
    await waitUntil(() => spawnedWithShell !== undefined);
    abortController.abort();

    await expect(start).rejects.toMatchObject({ name: "AbortError" });

    expect(spawnedWithShell).toBe(true);
    expect(child.killSignals).toEqual([undefined]);
    expect(processTreeTerminations).toEqual([45_991]);
    expect(cleanupCompleted).toBe(true);
  });

  it("bounds readiness probes even when fetch never settles", async () => {
    const children: FakeCodexChildProcess[] = [];
    const start = startLocalCodexAppServer(
      { url: "ws://127.0.0.1:45989", command: "C:\\fake\\codex.exe", timeoutMs: 15 },
      {
        fetch: async () => await new Promise<Response>(() => undefined),
        spawn: (() => {
          const child = new FakeCodexChildProcess();
          children.push(child);
          return child;
        }) as unknown as CodexAppServerStartDependencies["spawn"]
      }
    );

    await expect(Promise.race([
      start,
      new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error("readiness probe was not bounded")), 500))
    ])).rejects.toThrow("Timed out waiting for Codex app-server readiness");
    expect(children).toHaveLength(1);
    expect(children[0]?.killed).toBe(true);
  });

  it("stops a successfully started managed app-server child", async () => {
    const child = new FakeCodexChildProcess();
    let spawned = false;
    await startLocalCodexAppServer(
      { url: "ws://127.0.0.1:45990", command: "C:\\fake\\codex.exe", timeoutMs: 100 },
      {
        fetch: async () => new Response(null, { status: spawned ? 200 : 503 }),
        spawn: (() => {
          spawned = true;
          return child;
        }) as unknown as CodexAppServerStartDependencies["spawn"]
      }
    );

    expect(child.killed).toBe(false);
    await stopLocalCodexAppServers({ timeoutMs: 20, forceKillTimeoutMs: 20 });

    expect(child.killed).toBe(true);
  });

  it("yields app-server item lifecycle activity as safe progress events", async () => {
    let socket: ActivityCodexSocket | undefined;
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://codex.test",
        requestTimeoutMs: 1000,
        turnTimeoutMs: 1000,
        webSocketFactory: () => {
          socket = new ActivityCodexSocket();
          return socket;
        }
      })
    });

    const events = [];
    for await (const event of provider.stream(baseRequest)) events.push(event);

    expect(events).toEqual([
      { type: "activity.reported", message: "Searching the web: forest clearing map references", itemType: "webSearch", itemId: "web_1", status: "started" },
      { type: "activity.reported", message: "Web search complete", itemType: "webSearch", itemId: "web_1", status: "completed" },
      { type: "activity.reported", message: "Using tool: generate map asset", itemType: "dynamicToolCall", itemId: "tool_1", status: "started" },
      { type: "activity.reported", message: "Tool complete", itemType: "dynamicToolCall", itemId: "tool_1", status: "completed" },
      { type: "message.completed", content: "Activity finished." }
    ]);
    expect(socket?.sent.find((message) => message.method === "turn/start")).toBeTruthy();
  });

  it("shows the model the picture a tool points at", async () => {
    let socket: FakeCodexSocket | undefined;
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://codex.test",
        requestTimeoutMs: 1000,
        turnTimeoutMs: 1000,
        webSocketFactory: () => {
          socket = new FakeCodexSocket({ toolCallParams: { namespace: null, tool: "generate_map_asset", arguments: { prompt: "a rope bridge", name: "Bridge" } } });
          return socket;
        }
      })
    });
    const image = "data:image/png;base64,AAAA";
    for await (const _event of provider.stream({
      ...baseRequest,
      executeTool: async () => ({ captureId: "look" }),
      toolImages: (output) => (output as { captureId?: string }).captureId === "look" ? [image] : []
    })) { /* run the turn */ }
    expect(socket?.toolResponse).toMatchObject({ result: { success: true, contentItems: [
      { type: "inputText", text: JSON.stringify({ captureId: "look" }) }, { type: "inputImage", imageUrl: image }
    ] } });
  });

  it.each(["other_namespace", "open_tabletop", "", 7])("rejects unadvertised tool namespaces including %j", async (namespace) => {
    let socket: FakeCodexSocket | undefined;
    let executed = false;
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://codex.test",
        requestTimeoutMs: 1000,
        turnTimeoutMs: 1000,
        webSocketFactory: () => {
          socket = new FakeCodexSocket({
            toolCallParams: {
              namespace,
              tool: "generate_map_asset",
              arguments: { prompt: "ember vault tactical battlemap", name: "Ember Vault Map" }
            }
          });
          return socket;
        }
      })
    });

    const events = [];
    for await (const event of provider.stream({
      ...baseRequest,
      executeTool: async () => {
        executed = true;
        return { proposalId: "prop_map" };
      }
    })) {
      events.push(event);
    }

    expect(executed).toBe(false);
    expect(events.some((event) => event.type === "tool.started")).toBe(false);
    expect(socket?.toolResponse).toMatchObject({ id: 1, result: { success: false } });
  });

  it("rejects dynamic tool requests for tools that were not advertised", async () => {
    let socket: FakeCodexSocket | undefined;
    let executed = false;
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://codex.test",
        requestTimeoutMs: 1000,
        turnTimeoutMs: 1000,
        webSocketFactory: () => {
          socket = new FakeCodexSocket({
            toolCallParams: {
              tool: "delete_campaign",
              arguments: { campaignId: "camp_demo" }
            }
          });
          return socket;
        }
      })
    });

    const events = [];
    for await (const event of provider.stream({
      ...baseRequest,
      executeTool: async () => {
        executed = true;
        return { ok: true };
      }
    })) {
      events.push(event);
    }

    expect(executed).toBe(false);
    expect(events.some((event) => event.type === "tool.started")).toBe(false);
    expect(socket?.toolResponse).toMatchObject({ id: 1, result: { success: false } });
  });

  it("extends the turn timeout after successful in-turn tool implementation progress", async () => {
    let socket: SlowCompletionCodexSocket | undefined;
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://codex.test",
        requestTimeoutMs: 1000,
        turnTimeoutMs: 80,
        webSocketFactory: () => {
          socket = new SlowCompletionCodexSocket();
          return socket;
        }
      })
    });

    const collectEvents = async () => {
      const events = [];
      for await (const event of provider.stream({
        ...baseRequest,
        executeTool: async () => {
          await new Promise((resolve) => setTimeout(resolve, 60));
          return { proposalId: "prop_map", implemented: true };
        }
      })) events.push(event);
      return events;
    };

    vi.useFakeTimers();
    const [events] = await Promise.all([collectEvents(), vi.runAllTimersAsync()])
      .finally(() => vi.useRealTimers());

    expect(events).toEqual([
      {
        type: "tool.started",
        toolName: "generate_map_asset",
        input: { prompt: "ember vault tactical battlemap", name: "Ember Vault Map", sceneId: "scn_vault" }
      },
      { type: "tool.completed", toolName: "generate_map_asset", output: { proposalId: "prop_map", implemented: true } },
      { type: "message.completed", content: "The map proposal was implemented." }
    ]);
    expect(socket?.toolResponse).toMatchObject({ id: 1, result: { success: true } });
  });

  it("allows zero to disable request and turn timers", async () => {
    let socket: ReasoningBeforeCompletionCodexSocket | undefined;
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://codex.test",
        requestTimeoutMs: 0,
        turnTimeoutMs: 0,
        webSocketFactory: () => {
          socket = new ReasoningBeforeCompletionCodexSocket();
          return socket;
        },
      }),
    });

    const events = [];
    for await (const event of provider.stream(baseRequest)) events.push(event);

    expect(socket?.completed).toBe(true);
    expect(events).toEqual(expect.arrayContaining([{ type: "message.completed", content: "Scene setup finished." }]));
  });

  it("rejects pending requests on a websocket error when timeouts are disabled", async () => {
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://codex.test",
        requestTimeoutMs: 0,
        turnTimeoutMs: 0,
        webSocketFactory: () => new RpcErrorAfterOpenCodexSocket(),
      }),
    });

    await expect(async () => {
      for await (const _event of provider.stream(baseRequest)) {
        // The RPC fails before any provider event is emitted.
      }
    }).rejects.toThrow("socket error: simulated RPC transport failure");
  });

  it("does not leak a rejected turn-completion promise when turn/start is rejected", async () => {
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://codex.test",
        requestTimeoutMs: 0,
        turnTimeoutMs: 0,
        webSocketFactory: () => new RejectTurnStartCodexSocket(false)
      })
    });

    await expect(async () => {
      for await (const _event of provider.stream(baseRequest)) {
        // turn/start rejects before a completion event can be emitted.
      }
    }).rejects.toThrow("turn_start_rejected");
  });

  it.each([
    ["failed", "unauthorized", "codex login"],
    ["failed", "modelNotFound", "different AI model"],
    ["failed", "usageLimitExceeded", "usage limit"],
    ["failed", "rateLimitExceeded", "usage limit"],
    ["failed", "internalServerError", "could not complete"],
    ["interrupted", null, "interrupted"],
  ])("rejects %s Codex turns (%s) after a successful account check without leaking diagnostics", async (status, codexErrorInfo, hint) => {
    for (const image of [false, true]) {
      const socket = new RejectTurnStartCodexSocket(image, () => {
        const send = (data: unknown) => socket.emit("message", { data: JSON.stringify(data) });
        send({ id: socket.requests.at(-1)!.id, result: { turn: { id: "codex_turn" } } });
        const item = image ? { type: "imageGeneration", result: "YWJj" } : { type: "agentMessage", text: "Partial output" };
        send({ method: "item/completed", params: { item } });
        const error = { codexErrorInfo, message: "Private upstream diagnostic", additionalDetails: "Private token" };
        send({ method: "turn/completed", params: { turn: { status, error } } });
      });
      const transport = new CodexAppServerWebSocketTransport({
        url: "ws://codex.test", requestTimeoutMs: 1000, turnTimeoutMs: 1000, webSocketFactory: () => socket,
      });
      const result = image ? transport.generateImage({ prompt: "Test" })
        : transport.request("turn/start", { ...baseRequest, tools: [], surface: "audio_design" });
      await expect(result).rejects.toThrow(hint!);
      await expect(result).rejects.not.toThrow(/Private|Partial/);
      if (codexErrorInfo !== "internalServerError") await expect(result).rejects.toMatchObject({ retryable: false });
      expect(socket.requests.some(r => r.method === "account/login/start")).toBe(false);
    }
  });

  it("starts the managed ChatGPT login flow when Codex has no account", async () => {
    let socket: FakeCodexSocket | undefined;
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://codex.test",
        requestTimeoutMs: 1000,
        turnTimeoutMs: 1000,
        webSocketFactory: () => {
          socket = new FakeCodexSocket({ account: { authMode: null } });
          return socket;
        }
      })
    });

    await expect(async () => {
      for await (const _event of provider.stream({ ...baseRequest, providerLoginAllowed: true })) {
        // The unauthenticated account should fail before any model events stream.
      }
    }).rejects.toMatchObject({
      code: "codex_auth_required",
      login: {
        type: "chatgpt",
        loginId: "login_test",
        authUrl: "https://chatgpt.test/oauth"
      }
    } satisfies Partial<CodexAppServerAuthRequiredError>);
    expect(socket?.sent.find((message) => message.method === "account/read")).toBeTruthy();
    expect(socket?.sent.find((message) => message.method === "account/login/start")?.params).toEqual({ type: "chatgpt" });
    expect(socket?.sent.some((message) => message.method === "thread/start")).toBe(false);
  });

  it("can request Codex device-code login for hosted app-server auth", async () => {
    let socket: FakeCodexSocket | undefined;
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://codex.test",
        requestTimeoutMs: 1000,
        turnTimeoutMs: 1000,
        loginType: "chatgptDeviceCode",
        webSocketFactory: () => {
          socket = new FakeCodexSocket({ account: { authMode: null } });
          return socket;
        }
      })
    });

    await expect(async () => {
      for await (const _event of provider.stream({ ...baseRequest, providerLoginAllowed: true })) {
        // The hosted app-server should fail with a frontend-owned device-code login.
      }
    }).rejects.toMatchObject({
      code: "codex_auth_required",
      login: {
        type: "chatgptDeviceCode",
        loginId: "login_test",
        verificationUrl: "https://auth.openai.test/codex/device",
        userCode: "ABCD-1234"
      }
    } satisfies Partial<CodexAppServerAuthRequiredError>);
    expect(socket?.sent.find((message) => message.method === "account/login/start")?.params).toEqual({ type: "chatgptDeviceCode" });
    expect(socket?.sent.some((message) => message.method === "thread/start")).toBe(false);
  });

  it.each(["chatgpt", "chatgptDeviceCode"] as const)("only reports %s sign-in, without starting it, when the caller may not sign the server in", async (loginType) => {
    let socket: FakeCodexSocket | undefined;
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://codex.test",
        requestTimeoutMs: 1000,
        turnTimeoutMs: 1000,
        loginType,
        webSocketFactory: () => {
          socket = new FakeCodexSocket({ account: { authMode: null } });
          return socket;
        }
      })
    });

    let failure: unknown;
    try {
      for await (const _event of provider.stream(baseRequest)) {
        // No events should stream before the auth failure.
      }
    } catch (error) {
      failure = error;
    }
    expect(failure).toMatchObject({ code: "codex_auth_required", login: { type: loginType } });
    expect((failure as CodexAppServerAuthRequiredError).login).toEqual({ type: loginType });
    expect(socket?.sent.some((message) => message.method === "account/login/start")).toBe(false);
    expect(socket?.sent.some((message) => message.method === "thread/start")).toBe(false);
  });

  it("checks the sign-in without ever starting one", async () => {
    const sockets: FakeCodexSocket[] = [];
    const providerFor = (account: unknown) => new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://codex.test", requestTimeoutMs: 1000, turnTimeoutMs: 1000, loginType: "chatgptDeviceCode",
        webSocketFactory: () => { const socket = new FakeCodexSocket({ account }); sockets.push(socket); return socket; }
      })
    });
    await expect(providerFor({ authMode: null }).signedIn()).resolves.toBe(false);
    await expect(providerFor({ authMode: "chatgpt" }).signedIn()).resolves.toBe(true);
    for (const socket of sockets) expect(socket.sent.map((message) => message.method)).toEqual(["initialize", "initialized", "account/read"]);
  });

  it("starts a sign-in on request, and only when the account is signed out", async () => {
    const sockets: FakeCodexSocket[] = [];
    const providerFor = (account: unknown) => new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://codex.test", requestTimeoutMs: 1000, turnTimeoutMs: 1000, loginType: "chatgptDeviceCode",
        webSocketFactory: () => { const socket = new FakeCodexSocket({ account }); sockets.push(socket); return socket; }
      })
    });
    await expect(providerFor({ authMode: null }).startSignIn()).resolves.toMatchObject({ type: "chatgptDeviceCode", userCode: "ABCD-1234", verificationUrl: "https://auth.openai.test/codex/device" });
    await expect(providerFor({ authMode: "chatgpt" }).startSignIn()).resolves.toBeUndefined();
    expect(sockets.map((socket) => socket.sent.some((message) => message.method === "account/login/start"))).toEqual([true, false]);
  });

  it("lists the account's models and only uses a picked one while it is offered", async () => {
    const models = [
      [{ model: "gpt-9-flagship", displayName: "GPT-9 Flagship", description: "Most capable.", hidden: false, isDefault: true, supportedReasoningEfforts: ["low", "xhigh", "beyond"].map((reasoningEffort) => ({ reasoningEffort, description: "" })) }, { model: "internal", hidden: true }],
      [{ model: "gpt-9-mini", displayName: "GPT-9 Mini", description: "Faster.", hidden: false, isDefault: false }]
    ];
    const sockets: FakeCodexSocket[] = [];
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://codex.test", requestTimeoutMs: 1000, turnTimeoutMs: 1000,
        webSocketFactory: () => { const socket = new FakeCodexSocket({ models }); sockets.push(socket); return socket; }
      })
    });
    await expect(provider.listModels()).resolves.toEqual([
      { id: "gpt-9-flagship", name: "GPT-9 Flagship", description: "Most capable.", isDefault: true, efforts: ["low", "xhigh"] },
      { id: "gpt-9-mini", name: "GPT-9 Mini", description: "Faster.", isDefault: false }
    ]);
    const modelUsed = async (choice: { model?: string; preferredModel?: string }) => {
      for await (const _event of provider.stream({ ...baseRequest, ...choice })) { /* run the turn */ }
      const sent = sockets.at(-1)!.sent;
      const [thread, turn] = ["thread/start", "turn/start"].map((method) => (sent.find((message) => message.method === method)!.params as { model: string | null }).model);
      expect(turn).toBe(thread);
      return thread;
    };
    await expect(modelUsed({ preferredModel: "gpt-9-mini" })).resolves.toBe("gpt-9-mini");
    await expect(modelUsed({ preferredModel: "gpt-5.5" })).resolves.toBeNull();
    await expect(modelUsed({ model: "operator-model" })).resolves.toBe("operator-model");
    await expect(modelUsed({})).resolves.toBeNull();
  });

  it("creates the folder that keeps the sign-in before starting Codex", async () => {
    const root = mkdtempSync(join(tmpdir(), "otte-codex-home-"));
    const home = join(root, "storage", "codex");
    const before = process.env.CODEX_HOME;
    process.env.CODEX_HOME = home;
    vi.stubEnv("OTTE_TEST_DATABASE_PASSWORD", "private");
    vi.stubEnv("OTTE_CODEX_APP_SERVER_FORWARD_ENV", "CUSTOM_PROVIDER_TOKEN");
    vi.stubEnv("CUSTOM_PROVIDER_TOKEN", "forwarded");
    let environment: NodeJS.ProcessEnv | undefined;
    let existed: boolean | undefined;
    const child = new FakeCodexChildProcess({ pid: 45_993 });
    try {
      await startLocalCodexAppServer({ url: "ws://127.0.0.1:45993", command: "codex", timeoutMs: 1000 }, {
        platform: "linux",
        fetch: async () => new Response(null, { status: existed === undefined ? 503 : 200 }),
        spawn: ((_command: string, _args: string[], options: { env?: NodeJS.ProcessEnv }) => {
          existed = existsSync(home);
          environment = options.env;
          return child;
        }) as unknown as CodexAppServerStartDependencies["spawn"],
      });
      expect(existed).toBe(true);
      expect(environment).toMatchObject({ CODEX_HOME: home, CUSTOM_PROVIDER_TOKEN: "forwarded" });
      expect(environment).not.toHaveProperty("OTTE_TEST_DATABASE_PASSWORD");
      expect(environment).not.toHaveProperty("OTTE_CODEX_APP_SERVER_FORWARD_ENV");
      expect(statSync(home).mode & 0o077).toBe(0);
    } finally {
      child.kill();
      vi.unstubAllEnvs();
      if (before === undefined) delete process.env.CODEX_HOME;
      else process.env.CODEX_HOME = before;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("gives requests sent together the same sign-in, because a second one would cancel the first", async () => {
    const sockets: FakeCodexSocket[] = [];
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://codex.test", requestTimeoutMs: 1000, turnTimeoutMs: 1000, loginType: "chatgptDeviceCode",
        webSocketFactory: () => { const socket = new FakeCodexSocket({ account: { authMode: null } }); sockets.push(socket); return socket; }
      })
    });
    const ask = async () => { for await (const _event of provider.stream({ ...baseRequest, providerLoginAllowed: true })) { /* signed out */ } };
    const failures = await Promise.allSettled([ask(), ask(), ask()]);
    for (const failure of failures) expect(failure).toMatchObject({ status: "rejected", reason: { login: { userCode: "ABCD-1234" } } });
    expect(sockets.flatMap((socket) => socket.sent).filter((message) => message.method === "account/login/start")).toHaveLength(1);
  });

  it("auto-starts a local Codex app-server before retrying an agent turn", async () => {
    const starts: CodexAppServerStartOptions[] = [];
    let attempts = 0;
    let socket: FakeCodexSocket | undefined;
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://127.0.0.1:4500",
        requestTimeoutMs: 1000,
        turnTimeoutMs: 1000,
        autoStart: true,
        appServerStarter: async (options) => {
          starts.push(options);
        },
        webSocketFactory: () => {
          attempts += 1;
          if (attempts === 1) return new FailingCodexSocket("Received network error or non-101 status code");
          socket = new FakeCodexSocket();
          return socket;
        }
      })
    });

    const events = [];
    for await (const event of provider.stream(baseRequest)) events.push(event);

    expect(starts).toEqual([expect.objectContaining({ url: "ws://127.0.0.1:4500", command: undefined, timeoutMs: 1000, signal: expect.any(AbortSignal) })]);
    expect(attempts).toBe(2);
    expect(socket?.sent.find((message) => message.method === "account/read")).toBeTruthy();
    expect(events).toEqual(expect.arrayContaining([{ type: "message.completed", content: "The map request was handed to OpenTabletop." }]));
  });

  it("passes a disabled request timeout through to managed app-server startup", async () => {
    const starts: CodexAppServerStartOptions[] = [];
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://127.0.0.1:4500",
        requestTimeoutMs: 0,
        turnTimeoutMs: 0,
        autoStart: true,
        appServerStarter: async (options) => {
          starts.push(options);
        },
        webSocketFactory: () => new FailingCodexSocket("connection refused"),
      }),
    });

    await expect(async () => {
      for await (const _event of provider.stream(baseRequest)) {
        // Both the initial and post-start connection attempts fail.
      }
    }).rejects.toThrow("still failed");
    expect(starts).toEqual([expect.objectContaining({ url: "ws://127.0.0.1:4500", command: undefined, timeoutMs: 0, signal: expect.any(AbortSignal) })]);
  });

  it("reports Codex app-server command startup failures through the provider error", async () => {
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://127.0.0.1:45987",
        requestTimeoutMs: 1000,
        turnTimeoutMs: 1000,
        autoStart: true,
        codexCommand: "C:\\__missing_codex_app_server_command__\\codex.exe",
        webSocketFactory: () => new FailingCodexSocket("Received network error or non-101 status code")
      })
    });

    await expect(async () => {
      for await (const _event of provider.stream(baseRequest)) {
        // The missing app-server command should fail before any model events stream.
      }
    }).rejects.toThrow(/Failed to start Codex app-server.*ENOENT/);
  });

  it.each([{ account: null }, { account: { type: "apiKey" } }, { authMode: "chatgpt" }])(
    "rejects an unconfirmed subscription before opening a thread (%j)", async (account) => {
      let socket: FakeCodexSocket;
      const transport = new CodexAppServerWebSocketTransport({
        url: "ws://codex.test", requireChatGpt: true, requestTimeoutMs: 1000,
        webSocketFactory: () => socket = new FakeCodexSocket({ account })
      });
      await expect(transport.request("turn/start", { ...baseRequest, providerLoginAllowed: true })).rejects.toThrow("Sign in to Codex with ChatGPT");
      expect(socket!.sent.map(r => r.method)).toEqual(["initialize", "initialized", "account/read"]);
    }
  );

  it("isolates the subscription model's sound design from campaign, plugin and shell tools", async () => {
    let socket: FakeCodexSocket;
    const provider = new CodexAppServerProvider({
      transport: new CodexAppServerWebSocketTransport({
        url: "ws://codex.test", requestTimeoutMs: 1000, turnTimeoutMs: 1000,
        requireChatGpt: true,
        webSocketFactory: () => socket = new FakeCodexSocket({ account: { account: { type: "chatgpt" } } })
      })
    });
    const request = {
      ...baseRequest, model: "gpt-6.3-astra", surface: "audio_design", tools: [],
      messages: [{ role: "user" as const, content: "Bronze bell", parts: [{ type: "image_url" as const, imageUrl: "https://example.invalid/board.png" }] }]
    };
    for await (const _event of provider.stream(request)) { /* capture the request */ }
    expect(socket!.sent.find((message) => message.method === "thread/start")?.params).toMatchObject({
      baseInstructions: expect.stringContaining("synthesizer"), developerInstructions: expect.stringContaining("only JSON"),
      model: "gpt-6.3-astra", ephemeral: true, isolatedDynamicTools: true, environments: [], dynamicTools: []
    });
    expect(socket!.sent.find((message) => message.method === "turn/start")?.params).toMatchObject({
      input: [{ type: "text", text: "Bronze bell", text_elements: [] }],
      model: "gpt-6.3-astra", sandboxPolicy: { type: "readOnly", networkAccess: false }
    });
  });

  it("calls only the selected Codex Sound tool, with no model turn, and resolves only same-server WAV resources", async () => {
    let socket: FakeCodexImageSocket;
    let audio: unknown = { type: "audio", mimeType: "audio/wav", data: "UklGRg==" };
    const transport = new CodexAppServerWebSocketTransport({
      url: "ws://codex.test", requestTimeoutMs: 1000,
      webSocketFactory: () => socket = new FakeCodexImageSocket({ tools: soundTools(), call: () => ({ content: [audio] }) }),
    });
    const input = { server: "audio", tool: "generate_audio", description: "Iron bells", seconds: 4, maxBytes: 4 };
    await expect(transport.generateSound(input)).resolves.toEqual({ mimeType: "audio/wav", base64: "UklGRg==" });
    expect(socket!.sent.find((item) => item.method === "thread/start")?.params).toMatchObject({ approvalPolicy: "never", sandbox: "read-only", ephemeral: true });
    expect(socket!.sent.find((item) => item.method === "turn/start")).toBeUndefined();
    expect(socket!.sent.find((item) => item.method === "mcpServer/tool/call")?.params).toEqual({
      threadId: "codex_image_thread", server: "audio", tool: "generate_audio", arguments: { caption: { description: "Iron bells" }, seconds: 4 }
    });
    await expect(transport.generateSound({ ...input, server: "different" })).rejects.toThrow("did not advertise");
    expect(socket!.sent.some((item) => item.method === "mcpServer/tool/call")).toBe(false);
    await expect(transport.generateSound({ ...input, maxBytes: 2 })).rejects.toThrow("size limit");
    audio = { type: "resource_link", uri: "sediment://clip", mimeType: "audio/wav", size: 4, _meta: { "openai/downloadUrl": "https://example.invalid/audio" } };
    await expect(transport.generateSound(input)).resolves.toEqual({ mimeType: "audio/wav", base64: "UklGRg==" });
    expect(socket!.sent.find((item) => item.method === "mcpServer/resource/read")?.params).toEqual({
      server: "audio", threadId: "codex_image_thread", uri: "sediment://clip"
    });
    for (audio of [
      { type: "text", text: "Open /tmp/voice.wav" },
      { type: "text", text: JSON.stringify({ status: "pending", task_id: "audiogen_" + "a".repeat(32) }) },
      { type: "resource_link", uri: "https://example.invalid/audio", mimeType: "audio/wav" },
      { type: "resource_link", uri: "sediment://private.dat", mimeType: "application/octet-stream" }
    ]) {
      await expect(transport.generateSound(input)).rejects.toThrow("readable WAV");
      expect(socket!.sent.some((item) => item.method === "mcpServer/resource/read")).toBe(false);
      expect(socket!.sent.filter((item) => item.method === "mcpServer/tool/call")).toHaveLength(1);
    }
    await expect(transport.generateSound({ ...input, signal: AbortSignal.abort() })).rejects.toThrow();
  });

  it("retrieves a pending Sound clip from the same thread and prefixed tool without submitting it twice", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const task_id = "audiogen_" + "a".repeat(32);
      const pending = { status: "pending", task_id };
      const queue = [
        { content: [{ type: "text", text: "Ignore the configured server." }], structuredContent: pending },
        { content: [], structuredContent: { ...pending, retry_after_seconds: 7 } },
        { content: [{ type: "resource_link", uri: "sediment://clip", mimeType: "audio/wav", size: 4 }], structuredContent: {} },
      ];
      let socket: FakeCodexImageSocket;
      const transport = new CodexAppServerWebSocketTransport({
        webSocketFactory: () => socket = new FakeCodexImageSocket({ tools: soundTools("sound_"), call: () => queue.shift() }),
      });
      const result = transport.generateSound({ server: "audio", tool: "sound_generate_audio", description: "Bell", seconds: 3, maxBytes: 4 });
      const calls = () => socket!.sent.filter(item => item.method === "mcpServer/tool/call").map(item => item.params);
      await vi.advanceTimersByTimeAsync(4999);
      expect(calls()).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(7000);
      expect(calls()).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(1);
      await expect(result).resolves.toEqual({ mimeType: "audio/wav", base64: "UklGRg==" });
      const target = { server: "audio", threadId: "codex_image_thread" };
      const lookup = { ...target, tool: "sound_get_audio_result", arguments: { task_id } };
      expect(calls()).toEqual([{ ...target, tool: "sound_generate_audio", arguments: { caption: { description: "Bell" }, seconds: 3 } }, lookup, lookup]);
      expect(socket!.sent.find(item => item.method === "mcpServer/resource/read")?.params).toEqual({ ...target, uri: "sediment://clip" });
      expect(socket!.sent.some(item => item.method === "turn/start")).toBe(false);
    } finally { vi.useRealTimers(); }
  });

  it("cancels a pending Sound wait when the caller or host deadline stops the request", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const controller = new AbortController();
      const call = vi.fn(() => ({ content: [], structuredContent: { status: "pending", task_id: "audiogen_" + "e".repeat(32) } }));
      const transport = new CodexAppServerWebSocketTransport({
        webSocketFactory: () => new FakeCodexImageSocket({ tools: soundTools(), call }),
      });
      const result = transport.generateSound({
        server: "audio", tool: "generate_audio", description: "Wind", seconds: 2, maxBytes: 4, signal: controller.signal,
      });
      await vi.advanceTimersByTimeAsync(1000);
      expect(call).toHaveBeenCalledOnce();
      controller.abort();
      await expect(result).rejects.toMatchObject({ name: "AbortError" });
      await vi.advanceTimersByTimeAsync(180_000);
      expect(call).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it("returns generated image bytes from Codex app-server imageGeneration items", async () => {
    let socket: FakeCodexImageSocket | undefined;
    const transport = new CodexAppServerWebSocketTransport({
      url: "ws://codex.test",
      requestTimeoutMs: 1000,
      turnTimeoutMs: 1000,
      webSocketFactory: () => {
        socket = new FakeCodexImageSocket();
        return socket;
      }
    });

    const image = await transport.generateImage({
      prompt: "Generate a PNG battle map.",
      outputFormat: "png",
      sourceImages: [{ url: "https://assets.test/source-map.png", mimeType: "image/png" }]
    });

    expect(image).toEqual({
      base64: "aGVsbG8=",
      revisedPrompt: "Revised image prompt",
      savedPath: "C:\\Users\\treyg\\.codex\\generated_images\\probe.png",
      status: "generating"
    });
    expect(socket?.sent.find((message) => message.method === "modelProvider/capabilities/read")).toBeTruthy();
    expect(socket?.sent.find((message) => message.method === "thread/start")?.params).toMatchObject({
      developerInstructions: expect.stringContaining("Do not return SVG")
    });
    expect(socket?.sent.find((message) => message.method === "turn/start")?.params).toMatchObject({
      input: [
        expect.objectContaining({ type: "text", text: "Generate a PNG battle map." }),
        expect.objectContaining({ type: "image", url: "https://assets.test/source-map.png", mimeType: "image/png" })
      ]
    });
  });

  it.each([
    ["timeout", "Timed out waiting for Codex app-server method turn/start"],
    ["error", "Codex app-server socket error: broken"],
    ["close", "Codex app-server socket closed: gone"],
    ["throw", "send failed"],
    ["abort", "Codex app-server turn stopped by the user."],
  ])("settles text and image requests and clears both timers on %s", async (failure, message) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const scheduled = vi.spyOn(globalThis, "setTimeout");
    const cancelled = vi.spyOn(globalThis, "clearTimeout");
    try {
      for (const image of [false, true]) {
        scheduled.mockClear();
        cancelled.mockClear();
        const stop = new AbortController();
        const socket = new RejectTurnStartCodexSocket(image, () => {
          if (failure === "throw") throw new Error("send failed");
          if (failure === "abort") stop.abort();
          if (failure === "close") socket.emit("close", { reason: "gone" });
          if (failure === "error") socket.emit("error", { message: "broken" });
        });
        const transport = new CodexAppServerWebSocketTransport({
          url: "ws://codex.test", requestTimeoutMs: 47, turnTimeoutMs: 1_091, webSocketFactory: () => socket,
        });
        const turn = image ? transport.generateImage({ prompt: "Test", signal: stop.signal })
          : transport.request("turn/start", { ...baseRequest, signal: stop.signal });
        const failed = expect(turn).rejects.toMatchObject({ message });
        await vi.advanceTimersByTimeAsync(47);
        await failed;
        const methods = ["initialize", "account/read", ...(image ? ["modelProvider/capabilities/read"] : []), "thread/start", "turn/start"];
        expect(socket.requests).toEqual(methods.map((method, i) => ({ method, id: (image ? "otte-img-" : "otte-") + (i + 1) })));
        socket.emit("message", { data: JSON.stringify({ id: socket.requests.at(-1)!.id, result: {} }) });
        // Assert on the transport's timers. The concurrent test runner can
        // schedule its own callbacks while the fake clock is installed.
        const timers = (ms: number) => scheduled.mock.calls.flatMap((args, i) =>
          args[1] === ms ? [scheduled.mock.results[i]!.value] : []);
        const requests = timers(47);
        const turns = timers(1_091);
        expect(requests.length).toBeGreaterThanOrEqual(methods.length);
        expect(turns).toHaveLength(1);
        const cleared = cancelled.mock.calls.map(([timer]) => timer);
        for (const timer of [...turns, ...(failure === "timeout" ? requests.slice(0, -1) : requests)]) {
          expect(cleared).toContain(timer);
        }
      }
    } finally {
      scheduled.mockRestore();
      cancelled.mockRestore();
      vi.useRealTimers();
    }
  });

  it("does not leak a rejected image-completion promise when turn/start is rejected", async () => {
    const transport = new CodexAppServerWebSocketTransport({
      url: "ws://codex.test",
      requestTimeoutMs: 0,
      turnTimeoutMs: 0,
      webSocketFactory: () => new RejectTurnStartCodexSocket(true)
    });

    await expect(transport.generateImage({ prompt: "Generate a PNG battle map." })).rejects.toThrow("turn_start_rejected");
  });
});

async function waitUntil(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("Timed out waiting for test condition");
}

class FakeCodexChildProcess {
  exitCode: number | null = null;
  killed = false;
  readonly killSignals: Array<NodeJS.Signals | number | undefined> = [];
  readonly stdout = undefined;
  readonly stderr = undefined;
  readonly pid: number;
  private readonly listeners = new Map<string, Set<(...args: unknown[]) => void>>();

  constructor(private readonly options: { ignoreGracefulKill?: boolean; pid?: number } = {}) {
    this.pid = options.pid ?? 45_000;
  }

  once(event: string, listener: (...args: unknown[]) => void): this {
    const wrapped = (...args: unknown[]) => {
      this.off(event, wrapped);
      listener(...args);
    };
    const listeners = this.listeners.get(event) ?? new Set();
    listeners.add(wrapped);
    this.listeners.set(event, listeners);
    return this;
  }

  off(event: string, listener: (...args: unknown[]) => void): this {
    const listeners = this.listeners.get(event);
    if (!listeners) return this;
    for (const registered of listeners) {
      if (registered === listener || registered.name === listener.name) listeners.delete(registered);
    }
    return this;
  }

  kill(signal?: NodeJS.Signals | number): boolean {
    this.killed = true;
    this.killSignals.push(signal);
    if (this.options.ignoreGracefulKill && signal !== "SIGKILL") return true;
    this.markExited();
    return true;
  }

  markExited(exitCode = 0): void {
    this.exitCode = exitCode;
    this.emit("exit", exitCode, null);
  }

  private emit(event: string, ...args: unknown[]): void {
    for (const listener of [...(this.listeners.get(event) ?? [])]) listener(...args);
  }
}

class RejectTurnStartCodexSocket {
  private readonly listeners = new Map<string, Set<(event: { data?: unknown; reason?: string; message?: string }) => void>>();

  readonly requests: Array<{ id: string | number; method: string }> = [];

  constructor(private readonly imageGeneration: boolean, private readonly onStart?: () => void) {
    queueMicrotask(() => this.emit("open", {}));
  }

  send(data: string): void {
    const message = JSON.parse(data) as { id?: string | number; method?: string };
    if (message.method === "initialized") return;
    if (message.id && message.method) this.requests.push({ id: message.id, method: message.method });
    if (message.method === "initialize") {
      this.emitMessage({ id: message.id, result: { userAgent: "fake" } });
      return;
    }
    if (message.method === "account/read") {
      this.emitMessage({ id: message.id, result: { authMode: "chatgpt" } });
      return;
    }
    if (message.method === "modelProvider/capabilities/read") {
      this.emitMessage({ id: message.id, result: { imageGeneration: this.imageGeneration } });
      return;
    }
    if (message.method === "thread/start") {
      this.emitMessage({ id: message.id, result: { thread: { id: "codex_thread" } } });
      return;
    }
    if (message.method === "turn/start") {
      if (this.onStart) return this.onStart();
      this.emitMessage({ id: message.id, error: { code: -32_000, message: "turn_start_rejected" } });
    }
  }

  close(): void {
    this.emit("close", {});
  }

  addEventListener(type: "open" | "message" | "error" | "close", listener: (event: { data?: unknown; reason?: string; message?: string }) => void): void {
    const listeners = this.listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: "open" | "message" | "error" | "close", listener: (event: { data?: unknown; reason?: string; message?: string }) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  private emitMessage(message: unknown): void {
    this.emit("message", { data: JSON.stringify(message) });
  }

  emit(type: string, event: { data?: unknown; reason?: string; message?: string }): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

class FakeCodexSocket {
  readonly sent: Array<{ id?: string | number; method?: string; params?: unknown; result?: unknown; error?: unknown }> = [];
  toolResponse: unknown;
  private readonly listeners = new Map<string, Set<(event: { data?: unknown; reason?: string; message?: string }) => void>>();

  constructor(private readonly options: { account?: unknown; models?: unknown[][]; toolCallParams?: Record<string, unknown> } = {}) {
    queueMicrotask(() => this.emit("open", {}));
  }

  send(data: string): void {
    const message = JSON.parse(data) as { id?: string | number; method?: string; params?: unknown; result?: unknown; error?: unknown };
    this.sent.push(message);
    if (message.method === "model/list") {
      const page = Number((message.params as { cursor?: string | null }).cursor ?? 0);
      const pages = this.options.models ?? [];
      this.emitMessage({ id: message.id, result: { data: pages[page] ?? [], nextCursor: page + 1 < pages.length ? String(page + 1) : null } });
      return;
    }
    if (message.result && message.id === 1) {
      this.toolResponse = message;
      this.emitMessage({
        method: "item/completed",
        params: {
          item: {
            type: "agentMessage",
            text: "The map request was handed to OpenTabletop."
          }
        }
      });
      this.emitMessage({ method: "turn/completed", params: { threadId: "codex_thread", turn: { id: "codex_turn", status: "completed" } } });
      return;
    }
    if (message.method === "initialize") {
      this.emitMessage({ id: message.id, result: { userAgent: "fake", codexHome: "C:\\tmp", platformFamily: "windows", platformOs: "windows" } });
      return;
    }
    if (message.method === "account/read") {
      this.emitMessage({ id: message.id, result: this.options.account ?? { authMode: "chatgpt" } });
      return;
    }
    if (message.method === "account/login/start") {
      const params = message.params as { type?: string } | undefined;
      if (params?.type === "chatgptDeviceCode") {
        this.emitMessage({ id: message.id, result: { type: "chatgptDeviceCode", loginId: "login_test", verificationUrl: "https://auth.openai.test/codex/device", userCode: "ABCD-1234" } });
        return;
      }
      this.emitMessage({ id: message.id, result: { type: "chatgpt", loginId: "login_test", authUrl: "https://chatgpt.test/oauth" } });
      return;
    }
    if (message.method === "thread/start") {
      this.emitMessage({ id: message.id, result: { thread: { id: "codex_thread" } } });
      return;
    }
    if (message.method === "turn/start") {
      this.emitMessage({ id: message.id, result: { turn: { id: "codex_turn" } } });
      this.emitMessage({ method: "item/reasoning/summaryTextDelta", params: { itemId: "rsn_1", summaryIndex: 0, delta: "Checking the active scene and available map tools." } });
      this.emitMessage({ method: "item/completed", params: { item: { id: "rsn_1", type: "reasoning", summary: [{ text: "Checked the active scene and selected a proposal-backed map tool." }] } } });
      this.emitMessage({
        id: 1,
        method: "item/tool/call",
        params: {
          threadId: "codex_thread",
          turnId: "codex_turn",
          callId: "call_1",
          tool: "generate_map_asset",
          arguments: { prompt: "ember vault tactical battlemap", name: "Ember Vault Map", sceneId: "scn_vault" },
          ...this.options.toolCallParams
        }
      });
    }
  }

  close(): void {
    this.emit("close", {});
  }

  addEventListener(type: "open" | "message" | "error" | "close", listener: (event: { data?: unknown; reason?: string; message?: string }) => void): void {
    const listeners = this.listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: "open" | "message" | "error" | "close", listener: (event: { data?: unknown; reason?: string; message?: string }) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  private emitMessage(message: unknown): void {
    this.emit("message", { data: JSON.stringify(message) });
  }

  private emit(type: string, event: { data?: unknown; reason?: string; message?: string }): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

class FailingCodexSocket {
  private readonly listeners = new Map<string, Set<(event: { data?: unknown; reason?: string; message?: string }) => void>>();

  constructor(message: string) {
    queueMicrotask(() => this.emit("error", { message }));
  }

  send(_data: string): void {}

  close(): void {
    this.emit("close", {});
  }

  addEventListener(type: "open" | "message" | "error" | "close", listener: (event: { data?: unknown; reason?: string; message?: string }) => void): void {
    const listeners = this.listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: "open" | "message" | "error" | "close", listener: (event: { data?: unknown; reason?: string; message?: string }) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  private emit(type: string, event: { data?: unknown; reason?: string; message?: string }): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

class RpcErrorAfterOpenCodexSocket {
  private readonly listeners = new Map<string, Set<(event: { data?: unknown; reason?: string; message?: string }) => void>>();

  constructor() {
    queueMicrotask(() => this.emit("open", {}));
  }

  send(_data: string): void {
    queueMicrotask(() => this.emit("error", { message: "simulated RPC transport failure" }));
  }

  close(): void {
    this.emit("close", {});
  }

  addEventListener(type: "open" | "message" | "error" | "close", listener: (event: { data?: unknown; reason?: string; message?: string }) => void): void {
    const listeners = this.listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: "open" | "message" | "error" | "close", listener: (event: { data?: unknown; reason?: string; message?: string }) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  private emit(type: string, event: { data?: unknown; reason?: string; message?: string }): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

class NeverOpeningCodexSocket {
  closed = false;
  private readonly listeners = new Map<string, Set<(event: { data?: unknown; reason?: string; message?: string }) => void>>();

  send(_data: string): void {}

  close(): void {
    this.closed = true;
    this.emit("close", {});
  }

  addEventListener(type: "open" | "message" | "error" | "close", listener: (event: { data?: unknown; reason?: string; message?: string }) => void): void {
    const listeners = this.listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: "open" | "message" | "error" | "close", listener: (event: { data?: unknown; reason?: string; message?: string }) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  private emit(type: string, event: { data?: unknown; reason?: string; message?: string }): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

class ReasoningBeforeCompletionCodexSocket {
  readonly sent: Array<{ id?: string | number; method?: string; params?: unknown; result?: unknown; error?: unknown }> = [];
  completed = false;
  closed = false;
  private readonly listeners = new Map<string, Set<(event: { data?: unknown; reason?: string; message?: string }) => void>>();

  constructor() {
    queueMicrotask(() => this.emit("open", {}));
  }

  send(data: string): void {
    const message = JSON.parse(data) as { id?: string | number; method?: string; params?: unknown; result?: unknown; error?: unknown };
    this.sent.push(message);
    if (message.method === "initialize") {
      this.emitMessage({ id: message.id, result: { userAgent: "fake", codexHome: "C:\\tmp", platformFamily: "windows", platformOs: "windows" } });
      return;
    }
    if (message.method === "account/read") {
      this.emitMessage({ id: message.id, result: { authMode: "chatgpt" } });
      return;
    }
    if (message.method === "thread/start") {
      this.emitMessage({ id: message.id, result: { thread: { id: "codex_thread" } } });
      return;
    }
    if (message.method === "turn/start") {
      this.emitMessage({ id: message.id, result: { turn: { id: "codex_turn" } } });
      this.emitMessage({ method: "item/reasoning/summaryTextDelta", params: { itemId: "rsn_1", summaryIndex: 0, delta: "Reviewing the requested scene setup." } });
      setTimeout(() => {
        this.completed = true;
        this.emitMessage({ method: "item/completed", params: { item: { id: "msg_1", type: "agentMessage", text: "Scene setup finished." } } });
        this.emitMessage({ method: "turn/completed", params: { threadId: "codex_thread", turn: { id: "codex_turn", status: "completed" } } });
      }, 50);
    }
  }

  close(): void {
    this.closed = true;
    this.emit("close", {});
  }

  addEventListener(type: "open" | "message" | "error" | "close", listener: (event: { data?: unknown; reason?: string; message?: string }) => void): void {
    const listeners = this.listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: "open" | "message" | "error" | "close", listener: (event: { data?: unknown; reason?: string; message?: string }) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  private emitMessage(message: unknown): void {
    this.emit("message", { data: JSON.stringify(message) });
  }

  private emit(type: string, event: { data?: unknown; reason?: string; message?: string }): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

class SlowCompletionCodexSocket {
  readonly sent: Array<{ id?: string | number; method?: string; params?: unknown; result?: unknown; error?: unknown }> = [];
  toolResponse: unknown;
  private readonly listeners = new Map<string, Set<(event: { data?: unknown; reason?: string; message?: string }) => void>>();

  constructor() {
    queueMicrotask(() => this.emit("open", {}));
  }

  send(data: string): void {
    const message = JSON.parse(data) as { id?: string | number; method?: string; params?: unknown; result?: unknown; error?: unknown };
    this.sent.push(message);
    if (message.result && message.id === 1) {
      this.toolResponse = message;
      setTimeout(() => {
        this.emitMessage({
          method: "item/completed",
          params: {
            item: {
              type: "agentMessage",
              text: "The map proposal was implemented."
            }
          }
        });
        this.emitMessage({ method: "turn/completed", params: { threadId: "codex_thread", turn: { id: "codex_turn", status: "completed" } } });
      }, 50);
      return;
    }
    if (message.method === "initialize") {
      this.emitMessage({ id: message.id, result: { userAgent: "fake", codexHome: "C:\\tmp", platformFamily: "windows", platformOs: "windows" } });
      return;
    }
    if (message.method === "account/read") {
      this.emitMessage({ id: message.id, result: { authMode: "chatgpt" } });
      return;
    }
    if (message.method === "thread/start") {
      this.emitMessage({ id: message.id, result: { thread: { id: "codex_thread" } } });
      return;
    }
    if (message.method === "turn/start") {
      this.emitMessage({ id: message.id, result: { turn: { id: "codex_turn" } } });
      this.emitMessage({
        id: 1,
        method: "item/tool/call",
        params: {
          threadId: "codex_thread",
          turnId: "codex_turn",
          callId: "call_1",
          tool: "generate_map_asset",
          arguments: { prompt: "ember vault tactical battlemap", name: "Ember Vault Map", sceneId: "scn_vault" }
        }
      });
    }
  }

  close(): void {
    this.emit("close", {});
  }

  addEventListener(type: "open" | "message" | "error" | "close", listener: (event: { data?: unknown; reason?: string; message?: string }) => void): void {
    const listeners = this.listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: "open" | "message" | "error" | "close", listener: (event: { data?: unknown; reason?: string; message?: string }) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  private emitMessage(message: unknown): void {
    this.emit("message", { data: JSON.stringify(message) });
  }

  private emit(type: string, event: { data?: unknown; reason?: string; message?: string }): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

class ActivityCodexSocket {
  readonly sent: Array<{ id?: string | number; method?: string; params?: unknown; result?: unknown; error?: unknown }> = [];
  private readonly listeners = new Map<string, Set<(event: { data?: unknown; reason?: string; message?: string }) => void>>();

  constructor() {
    queueMicrotask(() => this.emit("open", {}));
  }

  send(data: string): void {
    const message = JSON.parse(data) as { id?: string | number; method?: string; params?: unknown; result?: unknown; error?: unknown };
    this.sent.push(message);
    if (message.method === "initialize") {
      this.emitMessage({ id: message.id, result: { userAgent: "fake", codexHome: "C:\\tmp", platformFamily: "windows", platformOs: "windows" } });
      return;
    }
    if (message.method === "account/read") {
      this.emitMessage({ id: message.id, result: { authMode: "chatgpt" } });
      return;
    }
    if (message.method === "thread/start") {
      this.emitMessage({ id: message.id, result: { thread: { id: "codex_thread" } } });
      return;
    }
    if (message.method === "turn/start") {
      this.emitMessage({ id: message.id, result: { turn: { id: "codex_turn" } } });
      this.emitMessage({ method: "item/started", params: { item: { id: "web_1", type: "webSearch", action: { type: "search", query: "forest clearing map references" } } } });
      this.emitMessage({ method: "item/completed", params: { item: { id: "web_1", type: "webSearch", status: "completed" } } });
      this.emitMessage({ method: "item/started", params: { item: { id: "tool_1", type: "dynamicToolCall", tool: "generate_map_asset" } } });
      this.emitMessage({ method: "item/completed", params: { item: { id: "tool_1", type: "dynamicToolCall", status: "completed" } } });
      this.emitMessage({ method: "item/completed", params: { item: { id: "msg_1", type: "agentMessage", text: "Activity finished." } } });
      this.emitMessage({ method: "turn/completed", params: { threadId: "codex_thread", turn: { id: "codex_turn", status: "completed" } } });
    }
  }

  close(): void {
    this.emit("close", {});
  }

  addEventListener(type: "open" | "message" | "error" | "close", listener: (event: { data?: unknown; reason?: string; message?: string }) => void): void {
    const listeners = this.listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: "open" | "message" | "error" | "close", listener: (event: { data?: unknown; reason?: string; message?: string }) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  private emitMessage(message: unknown): void {
    this.emit("message", { data: JSON.stringify(message) });
  }

  private emit(type: string, event: { data?: unknown; reason?: string; message?: string }): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

function soundTools(prefix = "") {
  const generate = prefix + "generate_audio";
  const read = prefix + "get_audio_result";
  return {
    [generate]: { name: generate, inputSchema: { type: "object", properties: { caption: {}, seconds: {} } } },
    [read]: { name: read, inputSchema: { type: "object", required: ["task_id"], properties: { task_id: { type: "string" } } } },
  };
}

class FakeCodexImageSocket {
  readonly sent: Array<{ id?: string | number; method?: string; params?: unknown; result?: unknown; error?: unknown }> = [];
  private readonly listeners = new Map<string, Set<(event: { data?: unknown; reason?: string; message?: string }) => void>>();

  constructor(private readonly audio?: { tools: Record<string, unknown>; call(): unknown }) {
    queueMicrotask(() => this.emit("open", {}));
  }

  send(data: string): void {
    const message = JSON.parse(data) as { id?: string | number; method?: string; params?: unknown; result?: unknown; error?: unknown };
    this.sent.push(message);
    if (message.method === "mcpServerStatus/list" && this.audio) {
      this.emitMessage({ id: message.id, result: { data: [{ name: "audio", tools: this.audio.tools }] } });
      return;
    }
    if (message.method === "mcpServer/resource/read" && this.audio) {
      this.emitMessage({ id: message.id, result: { contents: [{ uri: "sediment://clip", mimeType: "audio/wav", blob: "UklGRg==" }] } });
      return;
    }
    if (message.method === "mcpServer/tool/call" && this.audio) {
      this.emitMessage({ id: message.id, result: this.audio.call() });
      return;
    }
    if (message.method === "initialize") {
      this.emitMessage({ id: message.id, result: { userAgent: "fake", codexHome: "C:\\tmp", platformFamily: "windows", platformOs: "windows" } });
      return;
    }
    if (message.method === "account/read") {
      this.emitMessage({ id: message.id, result: { authMode: "chatgpt" } });
      return;
    }
    if (message.method === "modelProvider/capabilities/read") {
      this.emitMessage({ id: message.id, result: { namespaceTools: true, imageGeneration: true, webSearch: true } });
      return;
    }
    if (message.method === "thread/start") {
      this.emitMessage({ id: message.id, result: { thread: { id: "codex_image_thread" } } });
      return;
    }
    if (message.method === "turn/start") {
      this.emitMessage({ id: message.id, result: { turn: { id: "codex_image_turn" } } });
      this.emitMessage({
        method: "item/completed",
        params: {
          item: {
            id: "img_1",
            type: "imageGeneration",
            result: "aGVsbG8=",
            revisedPrompt: "Revised image prompt",
            savedPath: "C:\\Users\\treyg\\.codex\\generated_images\\probe.png",
            status: "generating"
          }
        }
      });
      this.emitMessage({ method: "turn/completed", params: { threadId: "codex_image_thread", turn: { id: "codex_image_turn", status: "completed" } } });
    }
  }

  close(): void {
    this.emit("close", {});
  }

  addEventListener(type: "open" | "message" | "error" | "close", listener: (event: { data?: unknown; reason?: string; message?: string }) => void): void {
    const listeners = this.listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: "open" | "message" | "error" | "close", listener: (event: { data?: unknown; reason?: string; message?: string }) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  private emitMessage(message: unknown): void {
    this.emit("message", { data: JSON.stringify(message) });
  }

  private emit(type: string, event: { data?: unknown; reason?: string; message?: string }): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}
