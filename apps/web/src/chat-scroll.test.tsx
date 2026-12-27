import type { ChatMessage } from "@open-tabletop/core";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => ({ values: [] as unknown[], cursor: 0, changed: false, layouts: [] as (() => void)[], effects: [] as (() => void)[] }));

// Match the repository's editor rerender harness: preserve hook state and flush
// effects after attaching the stream ref, without introducing a DOM dependency.
vi.mock("react", async () => ({
  ...await vi.importActual<typeof import("react")>("react"),
  useId: () => "composer",
  useMemo: (create: () => unknown) => create(),
  useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
  useState: <T,>(initial: T | (() => T)) => {
    const index = hooks.cursor++;
    if (!(index in hooks.values)) hooks.values[index] = typeof initial === "function" ? (initial as () => T)() : initial;
    return [hooks.values[index], (next: T | ((value: T) => T)) => {
      const value = typeof next === "function" ? (next as (value: T) => T)(hooks.values[index] as T) : next;
      if (!Object.is(value, hooks.values[index])) { hooks.values[index] = value; hooks.changed = true; }
    }];
  },
  useRef: <T,>(initial: T) => {
    const index = hooks.cursor++;
    if (!(index in hooks.values)) hooks.values[index] = { current: initial };
    return hooks.values[index];
  },
  useEffect: (effect: () => void, deps?: unknown[]) => schedule(hooks.effects, effect, deps),
  useLayoutEffect: (effect: () => void, deps?: unknown[]) => schedule(hooks.layouts, effect, deps)
}));

function schedule(queue: (() => void)[], effect: () => void, deps?: unknown[]) {
  const index = hooks.cursor++;
  const previous = hooks.values[index] as unknown[] | undefined;
  if (!deps || !previous || deps.length !== previous.length || deps.some((value, position) => !Object.is(value, previous[position]))) {
    queue.push(effect);
    hooks.values[index] = deps;
  }
}

import { ChatRail, type ChatRailProps } from "./chat-rail.js";
import { interfaceMotionReduced } from "./interface-presence.js";
import { shortLandscape } from "./use-media.js";

vi.mock("./interface-presence.js", async () => ({
  ...await vi.importActual<typeof import("./interface-presence.js")>("./interface-presence.js"),
  interfaceMotionReduced: vi.fn()
}));

interface ElementNode { type?: unknown; props: Record<string, unknown> & { children?: ReactNode } }
function nodes(node: ReactNode): ElementNode[] {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!node || typeof node !== "object") return [];
  const element = node as ElementNode;
  return [element, ...nodes(element.props?.children)];
}
function text(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  return node && typeof node === "object" ? text((node as ElementNode).props?.children) : "";
}
function messages(start: number, count = 200): ChatMessage[] {
  return Array.from({ length: count }, (_, offset) => {
    const index = start + offset;
    const timestamp = new Date(Date.UTC(2026, 8, 6, 0, 0, index)).toISOString();
    return { id: `message-${index}`, campaignId: "campaign", userId: "sender", type: "plain", body: `Message ${index}`, visibility: "public", recipientUserIds: [], createdAt: timestamp, updatedAt: timestamp };
  });
}
function harness(initialMessages = messages(0)) {
  const noop = () => undefined;
  const asyncNoop = async () => undefined;
  const props: ChatRailProps = {
    campaignId: "campaign", currentUserId: "reader", command: "", setCommand: noop,
    messages: initialMessages, rolls: [], concealedRollIds: new Set(), members: [], presences: [], scenes: [],
    diceFormula: "1d20", setDiceFormula: noop, diceVisibility: "public", setDiceVisibility: noop,
    savedDiceFormulas: [], onRollDice: asyncNoop, onSaveDiceFormula: asyncNoop,
    onSubmitCommand: asyncNoop, onClearReply: noop, onReplyToMessage: noop, onEditMessage: asyncNoop,
    onDeleteMessage: asyncNoop, onModerateMessage: asyncNoop, canModerate: false, canRollDice: true, canWrite: true,
    dice3dEnabled: false, onToggleDice3d: noop, notificationPreference: "all", connectionState: "connected"
  };
  const stream = { clientHeight: 400, scrollHeight: 4000, scrollTop: 3600, scrollTo: vi.fn() };
  let view: ReactNode;
  const streamNode = () => nodes(view).find((node) => node.props["aria-label"] === "Chat messages")!;
  const render = (nextMessages = props.messages, beforePaint?: () => void) => {
    props.messages = nextMessages;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      hooks.cursor = 0;
      hooks.changed = false;
      hooks.effects = [];
      hooks.layouts = [];
      const component = ChatRail(props);
      view = (component.type as (input: ChatRailProps) => ReactNode)(component.props);
      (streamNode().props.ref as { current: unknown }).current = stream;
      for (const effect of hooks.layouts) effect();
      beforePaint?.();
      for (const effect of hooks.effects) effect();
      if (!hooks.changed) return view;
    }
    throw new Error("Chat effects did not settle");
  };
  const readOlder = () => {
    stream.scrollTop = 100;
    (streamNode().props.onScroll as (event: unknown) => void)({ currentTarget: stream });
    render();
    stream.scrollTo.mockClear();
  };
  const unread = () => {
    const button = nodes(view).find((node) => node.props.className === "ghost-button chat-jump-latest");
    return button ? text(button as ReactNode).trim() : "";
  };
  const jumpToLatest = () => {
    const button = nodes(view).find((node) => node.props.className === "ghost-button chat-jump-latest")!;
    (button.props.onClick as () => void)();
    render();
  };
  render();
  stream.scrollTo.mockClear();
  return { render, readOlder, unread, jumpToLatest, stream, props };
}

beforeEach(() => { hooks.values = []; hooks.cursor = 0; hooks.effects = []; hooks.changed = false; });

describe("chat scrolling across message window updates", () => {
  it("uses the composer ID for the empty-state shortcut, independently of the translated label", () => {
    const chat = harness([]);
    const elements = nodes(chat.render());
    const action = elements.find(node => node.props.text === "No messages yet.")?.props.action as { run(): void };
    const input = elements.find(node => node.props.inputId)?.props.inputId;
    const focus = vi.fn();
    vi.stubGlobal("document", { getElementById: (id: string) => id && id === input ? { focus } : null });
    try {
      action.run();
      expect(focus).toHaveBeenCalledOnce();
    } finally { vi.unstubAllGlobals(); }
  });

  it("follows the appended tail before paint when a full 200-message window shifts without growing", () => {
    const chat = harness();
    chat.render(messages(1), () => expect(chat.stream.scrollTo).toHaveBeenCalledWith({ top: 4000 }));
    expect(chat.stream.scrollTo).toHaveBeenCalledOnce();
    expect(chat.stream.scrollTo).toHaveBeenCalledWith({ top: 4000 });
    expect(chat.unread()).toBe("");
  });

  it("waits for a visible inspector before following messages received while hidden", () => {
    const chat = harness();
    chat.props.visible = false;
    chat.render(messages(1));
    expect(chat.stream.scrollTo).not.toHaveBeenCalled();
    chat.props.visible = true;
    chat.render(undefined, () => expect(chat.stream.scrollTo).toHaveBeenCalledWith({ top: 4000 }));
    expect(chat.unread()).toBe("");
  });

  it("preserves a history reader's position and unread count across a hidden inspector", () => {
    const chat = harness();
    chat.readOlder();
    chat.props.visible = false;
    chat.render(messages(1));
    chat.props.visible = true;
    chat.render();
    expect(chat.stream.scrollTo).not.toHaveBeenCalled();
    expect(chat.stream.scrollTop).toBe(100);
    expect(chat.unread()).toBe("1 new message - jump to latest");
  });

  it("returns to the latest roll on repeated explicit requests without resetting the reader on other renders", () => {
    let frame: FrameRequestCallback | undefined;
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frame = callback; return 1; });
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === shortLandscape, addEventListener() {} }));
    try {
      const chat = harness();
      chat.props.localDemo = true;
      const latest = { focus: vi.fn(), scrollIntoView: vi.fn() };
      Object.assign(chat.stream, { closest: () => null, querySelectorAll: () => [{}, latest] });
      const button = (label: string) => nodes(chat.render()).find(node => node.type === "button" && text(node as ReactNode) === label);
      for (const offset of [1, 2]) {
        (button("Show dice")!.props.onClick as () => void)();
        chat.readOlder();
        chat.render(messages(offset));
        expect(button("Hide dice")).toBeDefined();
        expect(chat.unread()).toBe("1 new message - jump to latest");
        const done = vi.fn();
        chat.props.destination = { kind: "latestRoll", done };
        chat.render();
        expect(button("Show dice")).toBeDefined();
        expect(chat.unread()).toBe("");
        frame!(0);
        expect(latest.scrollIntoView).toHaveBeenCalledTimes(offset);
        expect(done).toHaveBeenCalledWith(true);
        delete chat.props.destination;
        chat.render();
      }
    } finally { vi.unstubAllGlobals(); }
  });

  it("keeps the reader in older chat and counts each append in successive fixed-size windows", () => {
    const chat = harness();
    chat.readOlder();
    chat.render(messages(1));
    expect(chat.unread()).toBe("1 new message - jump to latest");
    chat.render(messages(3));
    expect(chat.unread()).toBe("3 new messages - jump to latest");
    expect(chat.stream.scrollTo).not.toHaveBeenCalled();
    expect(chat.stream.scrollTop).toBe(100);
  });

  it("does not count edits, prepended history, tail deletion, or reloaded known history as unread", () => {
    const chat = harness();
    chat.readOlder();
    chat.render(messages(0).map((message, index) => index === 199 ? { ...message, body: "Edited tail", editedAt: "2026-09-06T00:20:00.000Z" } : message));
    expect(chat.unread()).toBe("");
    chat.render(messages(-10, 210));
    expect(chat.unread()).toBe("");
    chat.render(messages(-10, 209));
    expect(chat.unread()).toBe("");
    chat.render(messages(-400));
    expect(chat.unread()).toBe("");
    chat.render(messages(0));
    expect(chat.unread()).toBe("");
    expect(chat.stream.scrollTo).not.toHaveBeenCalled();
    chat.render(messages(1));
    expect(chat.unread()).toBe("1 new message - jump to latest");
  });

  it("counts a full newer window after reconnect even when no prior IDs remain", () => {
    const chat = harness();
    chat.readOlder();
    chat.render(messages(250));
    expect(chat.unread()).toBe("200 new messages - jump to latest");
    expect(chat.stream.scrollTo).not.toHaveBeenCalled();
  });

  it("uses tail identity when appended messages share the prior tail timestamp", () => {
    const initial = messages(0);
    const chat = harness(initial);
    chat.readOlder();
    chat.render([...initial.slice(1), { ...messages(200, 1)[0]!, createdAt: initial.at(-1)!.createdAt }]);
    expect(chat.unread()).toBe("1 new message - jump to latest");
  });

  it.each([true, false])("clears unread and resumes following on jump, reduced motion %s", (reduced) => {
    vi.mocked(interfaceMotionReduced).mockReturnValueOnce(reduced);
    const chat = harness();
    chat.readOlder();
    chat.render(messages(1));
    chat.jumpToLatest();
    expect(chat.unread()).toBe("");
    expect(chat.stream.scrollTo).toHaveBeenCalledWith({ top: 4000, behavior: reduced ? "instant" : "smooth" });
    chat.stream.scrollTo.mockClear();
    chat.render(messages(2));
    expect(chat.stream.scrollTo).toHaveBeenCalledWith({ top: 4000 });
    expect(chat.unread()).toBe("");
  });
});
