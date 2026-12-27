import type { CardDeck, CardDeckInput, ChatMessage } from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { blankCanvasChatMessage, blankCanvasTableRoll, createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { newCreationKey } from "./creation-receipt.js";
import type { MacroControls } from "./dice-macro-state.js";
import type { TableOutbox } from "./table-outbox.js";
import { useChatMessageEdit } from "./use-chat-message-edit.js";
import { useTableChat } from "./use-table-chat.js";
import { useWorkspaceRequests } from "./use-workspace-requests.js";

// Keep state and refs across renders while driving the real command callbacks,
// request registry and retry keys without a browser or an API server.
const hooks = vi.hoisted(() => ({ cursor: 0, values: [] as unknown[] }));
vi.mock("react", async () => {
  function useState<T>(initial: T | (() => T)) {
    const i = hooks.cursor++;
    if (!(i in hooks.values)) hooks.values[i] = typeof initial === "function" ? (initial as () => T)() : initial;
    return [hooks.values[i], (next: T | ((value: T) => T)) => {
      hooks.values[i] = typeof next === "function" ? (next as (value: T) => T)(hooks.values[i] as T) : next;
    }];
  }
  return { ...await vi.importActual<typeof import("react")>("react"), useState, useRef: (value: unknown) => useState({ current: value })[0],
    useMemo: (factory: () => unknown) => factory(), useSyncExternalStore: (_subscribe: unknown, read: () => unknown) => read() };
});

function table(local = false, device = false) {
  const snapshot = createBlankCanvasDemoSnapshot();
  const self = snapshot.members[0]!;
  if (device) self.permissions = ["chat.read", "chat.write", "dice.roll", "campaign.update"];
  const { campaignId, userId } = self;
  for (const [id, displayName] of [["owl", "Blue Owl"], ["bird", "Blue Bird"]] as const) {
    snapshot.members.push({ ...self, id: "member-" + id, userId: id, user: { id, displayName, email: id + "@example.test" } });
  }
  function message(id: string) {
    return blankCanvasChatMessage({ id, campaignId, userId }, { body: id, type: "plain", visibility: "public", recipientUserIds: [] });
  }
  const first = message("one"), second = message("two");
  snapshot.chat.push(first, second);
  const snapshotRef = { current: snapshot };
  const selection = { current: { userId, campaignId, sceneId: snapshot.scenes[0]!.id } };
  const refreshTable = vi.fn(async (_sync?: boolean) => snapshotRef.current);
  const post = vi.fn<TableOutbox["post"]>();
  const reviewFormula = vi.fn<MacroControls["reviewFormula"]>();
  const controls = { reviewFormula, create: vi.fn() };
  const macroDesk = { controls, command: vi.fn() };
  const status = vi.fn();
  const reveal = vi.fn();
  const invalidate = vi.fn();
  let id = 0;
  let requests!: ReturnType<typeof useWorkspaceRequests>;
  function render() {
    hooks.cursor = 0;
    const { campaignId, userId, sceneId } = selection.current;
    requests = useWorkspaceRequests(selection, snapshotRef, async () => snapshotRef.current);
    return useTableChat({
      campaignId, currentUserId: userId, messages: snapshotRef.current.chat, actors: snapshotRef.current.actors, snapshotRef, requests,
      deviceSeat: device ? self : undefined,
      setSnapshot(update) { snapshotRef.current = typeof update === "function" ? update(snapshotRef.current) : update; },
      demo: local ? { sceneId, nextId: (prefix) => prefix + (++id) } : undefined,
      diceFormula: " 1d12 ", diceVisibility: "gm_only", macroDesk, outbox: { post }, refreshTable,
      invalidateInFlightRefreshes: invalidate, setStatus: status, setRollStatusAfterDiceReveal: reveal
    });
  }
  function draft(text: string, reply?: ChatMessage) {
    const { rail } = render();
    rail.setCommand(text);
    if (reply) rail.onReplyToMessage(reply);
    return render().rail;
  }
  function edit() {
    const { rail } = render();
    return useChatMessageEdit(snapshotRef.current.chat[0]!, rail.onEditMessage);
  }
  return {
    campaignId, userId, first, second, selection, render, draft, edit, refreshTable, post, status, reveal, invalidate, macroDesk,
    snapshot: () => snapshotRef.current, abort: () => requests.abortWorkspaceRequests()
  };
}

beforeEach(() => {
  hooks.values.length = 0;
  deviceStorage();
});

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("table chat actions", () => {
  it("uses live chat and roll confirmations without reloading the campaign or signing all of its assets", async () => {
    const t = table(false, true);
    const line = { ...t.first, id: "new", body: "I enter the tower" };
    const roll = blankCanvasTableRoll({ userId: t.userId, campaignId: t.campaignId, id: "cast" }, "1d20", "public", "Table roll");
    const rolled = { ...line, id: "rolled", rollId: roll.id, type: "roll" as const };
    t.post.mockImplementationOnce(async () => {
      t.snapshot().chat.push(line);
      return line;
    }).mockImplementationOnce(async () => {
      t.snapshot().rolls.push(roll);
      setTimeout(() => t.snapshot().chat.push(rolled), 0);
      return roll;
    });
    await t.draft(line.body).onSubmitCommand();
    expect(t.status).toHaveBeenCalledWith("Synced");
    await t.draft("/r 1d20").onSubmitCommand();
    expect(t.reveal).toHaveBeenCalledWith(roll, "Rolled " + roll.total);
    expect(t.refreshTable).not.toHaveBeenCalled();
    expect(t.snapshot().chat.filter(message => message.id === line.id)).toHaveLength(1);
  });

  it("reconciles missing and incomplete live posts without putting stale receipts into chat", async () => {
    const t = table(false, true);
    const line = { ...t.first, id: "missing" };
    const cast = blankCanvasTableRoll({ userId: t.userId, campaignId: t.campaignId, id: "cast" }, "1d20", "public", "Table roll");
    t.post.mockResolvedValueOnce(line).mockResolvedValueOnce(cast);
    await t.draft("Missed message").onSubmitCommand();
    t.snapshot().rolls.push(cast);
    await t.draft("/r 1d20").onSubmitCommand();
    expect(t.refreshTable.mock.calls).toEqual([[true], [false]]);
    expect(t.snapshot().chat).not.toContain(line);
  });

  it("cancels a delayed fallback when the sender leaves the campaign", async () => {
    const t = table(false, true);
    t.post.mockImplementationOnce(async () => {
      setTimeout(t.abort, 0);
      return { ...t.first, id: "missing" };
    });
    await t.draft("Before leaving").onSubmitCommand();
    expect(t.refreshTable).not.toHaveBeenCalled();
  });

  it("keeps a selected group in this tab across sends without restoring it or its text", async () => {
    const memory = deviceStorage();
    const t = table(false, true);
    const group = { visibility: "whisper", recipientUserIds: ["bird", "owl"] };
    t.draft("A saved public idea").onWhisperTo!(["bird", "owl", "owl"]);
    expect(memory.size).toBe(0);
    const privateText = t.draft("A private signal [[1d4]]");
    expect(privateText.commandAudience).toEqual(group);
    expect(privateText.inlinePreview).toEqual({ audience: group, formula: "1d4" });
    expect(memory.size).toBe(0);
    await privateText.onSubmitCommand("inline");
    expect(t.post.mock.calls[0]![0]).toMatchObject({ kind: "chat", data: {
      ...group, body: "A private signal [[1d4]]", type: "whisper", inlineRoll: true,
    } });
    expect(t.render().rail).toMatchObject({ command: "", commandAudience: group });
    t.render().beginChatDraft("gm");
    expect(t.render().rail.command).toBe("");
    const pending = t.draft("/me lights the lantern").onSubmitCommand();
    t.draft("Another secret");
    await pending;
    expect(t.post.mock.calls[1]![0].data).toMatchObject({ ...group, body: "lights the lantern", type: "emote" });
    expect(t.render().rail).toMatchObject({ command: "Another secret", commandAudience: group });
    expect(memory.size).toBe(0);
    hooks.values.length = 0;
    expect(t.render().rail.command).toBe("");
    expect(t.render().rail.whisperTo).toBeUndefined();
    expect(t.post).toHaveBeenCalledTimes(2);
  });

  it("rejects conflicting commands, a lost recipient and private reply expansion without leaking the draft", async () => {
    const memory = deviceStorage();
    const t = table(false, true);
    const recipients = ["owl", "bird"];
    t.render().rail.onWhisperTo!(recipients);
    for (const command of ["/gm Hidden", "/w owl Secret", "/roll 1d20", "/gr 1d6", "/macro Secret", "/unknown"]) {
      const rail = t.draft(command);
      expect(rail.commandAudience).toHaveProperty("error");
      await rail.onSubmitCommand();
      expect(t.render().rail.command).toBe(command);
    }
    Object.assign(t.first, { userId: "owl", visibility: "whisper", recipientUserIds: [t.userId] });
    const expanded = t.draft("A reply", t.first);
    expect(expanded.replyAudience).toHaveProperty("error");
    await expanded.onSubmitCommand();
    expanded.onClearReply();
    const staged = t.draft("Before losing chat [[1d6]]");
    t.snapshot().members.find((member) => member.userId === "bird")!.permissions = [];
    await staged.onSubmitCommand("inline");
    expect(t.status).toHaveBeenLastCalledWith(expect.stringContaining("chat access"));
    expect(t.render().rail.whisperTo).toEqual(recipients);
    expect(t.render().rail.commandAudience).toHaveProperty("error");
    t.render().rail.onWhisperTo!([]);
    await t.render().rail.onSubmitCommand();
    expect(t.post).not.toHaveBeenCalled();
    expect(t.macroDesk.command).not.toHaveBeenCalled();
    t.render().rail.onWhisperTo!(["owl"]);
    await t.draft("A narrower reply", t.first).onSubmitCommand();
    expect(t.post.mock.calls[0]![0].data).toMatchObject({ visibility: "whisper", recipientUserIds: ["owl"], replyToMessageId: t.first.id });
    t.draft("Do not publish").onWhisperTo!();
    expect(t.render().rail.command).toBe("");
    expect(t.render().rail.whisperTo).toBeUndefined();
    expect(memory.size).toBe(0);
    await t.render().rail.onSubmitCommand();
    expect(t.post).toHaveBeenCalledTimes(1);
  });

  it("never carries a selected audience to another seat or lets an old send clear a changed group", async () => {
    deviceStorage();
    const t = table(false, true);
    t.render().rail.onWhisperTo!(["owl"]);
    const pending = t.draft("A private note").onSubmitCommand();
    t.render().rail.onWhisperTo!(["bird"]);
    await pending;
    expect(t.render().rail).toMatchObject({ command: "A private note", whisperTo: ["bird"] });
    t.selection.current.userId = "owl";
    expect(t.render().rail.command).toBe("");
    expect(t.render().rail.whisperTo).toBeUndefined();
    expect(t.render().rail.onWhisperTo).toBeUndefined();
    t.selection.current.userId = t.userId;
    expect(t.render().rail.command).toBe("");
    expect(t.render().rail.whisperTo).toBeUndefined();
    t.snapshot().members[0]!.permissions = ["chat.read"];
    expect(t.render().rail.onWhisperTo).toBeUndefined();
  });

  it("sends the speaker revision once, leaves no character draft on disk and retains a private reply typed in flight", async () => {
    const memory = deviceStorage();
    const t = table(false, true);
    t.snapshot().members[0]!.permissions.push("actor.read", "actor.update");
    const time = "2026-10-20T00:00:00.000Z";
    const actor = {
      id: "hero", name: "Eli", campaignId: t.campaignId, systemId: "basic", type: "character", data: {}, permissions: {},
      createdAt: time, updatedAt: time,
    };
    t.snapshot().actors.push(actor);
    const speakAs = { actorId: actor.id, expectedActorUpdatedAt: time };
    const normal = t.draft("My tale");
    expect(memory.size).toBe(1);
    expect(normal.speakerOptions).toMatchObject([{ name: "Eli", actor: speakAs }]);
    normal.onSpeakAs(speakAs);
    expect(memory.size).toBe(0);
    expect(t.render().rail.speaker).toEqual({ name: "Eli" });
    for (const text of ["/roll d20", "/ooc Stop", "/macro secret", "/w"]) {
      const invalid = t.draft(text);
      expect(invalid.speaker?.error).toBeTruthy();
      await invalid.onSubmitCommand();
    }
    expect(t.post).not.toHaveBeenCalled();
    expect(t.macroDesk.command).not.toHaveBeenCalled();
    Object.assign(t.first, { userId: "owl", visibility: "whisper", recipientUserIds: [t.userId] });
    const send = t.draft("/me lights [[1d6]] candles", t.first).onSubmitCommand("inline");
    t.draft("Another secret");
    await send;
    expect(t.post.mock.calls[0]![0]).toEqual({ kind: "chat", data: {
      campaignId: t.campaignId, body: "lights [[1d6]] candles", type: "emote", visibility: "whisper", recipientUserIds: ["owl"],
      inlineRoll: true, replyToMessageId: t.first.id, speakAs,
    } });
    const next = t.render().rail;
    expect(next.speaker).toBeUndefined();
    expect(next).toMatchObject({ command: "Another secret", replyTarget: t.first, replyAudience: { visibility: "whisper" } });
    expect(memory.size).toBe(0);
    next.onSpeakAs(speakAs);
    actor.updatedAt = "2027-01-01T00:00:00.000Z";
    const changed = t.render().rail;
    expect(changed.speaker?.error).toContain("changed");
    expect(changed.speaker?.name).toBeUndefined();
    await changed.onSubmitCommand();
    expect(t.post).toHaveBeenCalledTimes(1);
    changed.onSpeakAs(undefined);
    await t.render().rail.onSubmitCommand();
    expect(t.post.mock.calls[1]![0].data).not.toHaveProperty("speakAs");
    expect(t.post.mock.calls[1]![0].data).toMatchObject({ visibility: "whisper", recipientUserIds: ["owl"] });
  });

  it("keeps a newly chosen speaker on a late unrelated receipt and drops it on lost control", async () => {
    deviceStorage();
    const t = table(false, true);
    t.snapshot().members[0]!.permissions.push("actor.read", "actor.update");
    t.snapshot().actors.push({
      id: "hero", campaignId: t.campaignId, systemId: "basic", type: "npc", name: "Eli", data: {}, permissions: {},
      createdAt: "2026-10-20T00:00:00.000Z", updatedAt: "2026-10-20T00:00:00.000Z",
    });
    const text = t.draft("A story");
    const pending = text.onSubmitCommand();
    text.onSpeakAs(text.speakerOptions[0]!.actor);
    await pending;
    expect(t.render().rail).toMatchObject({ command: "A story", speaker: { name: "Eli" } });
    t.snapshot().actors[0]!.ownerUserId = "owl";
    expect(t.render().rail.speakerOptions).toEqual([]);
    await t.render().rail.onSubmitCommand();
    expect(t.post).toHaveBeenCalledTimes(1);
    hooks.values.length = 0;
    expect(t.render().rail).toMatchObject({ command: "", speaker: undefined });
  });

  it("remembers only confirmed public numeric table rolls, independently of legacy presets and private actions", async () => {
    const memory = deviceStorage();
    memory.set("otte:savedDiceFormulas", JSON.stringify(["9d4+30", "/gmroll 2d8", "d20+@ask.secret"]));
    const t = table(false, true);
    const identity = { id: "roll", campaignId: t.campaignId, userId: t.userId };
    const post = (formula: string, visibility: "public" | "gm_only" = "public") =>
      t.post.mockResolvedValueOnce(blankCanvasTableRoll(identity, formula, visibility, "Table roll"));
    expect(t.render().rail.savedDiceFormulas).not.toContain("9d4+30");
    expect(memory.size).toBe(1);
    for (const formula of ["5d10>=8", "4dF + 2", "5d10>=8"]) {
      post(formula);
      await t.draft("/roll " + formula).onSubmitCommand();
    }
    expect(t.render().rail.savedDiceFormulas.slice(0, 2)).toEqual(["5d10>=8", "4dF+2"]);
    post("2d8+123", "gm_only");
    await t.draft("/gr 2d8+123").onSubmitCommand();
    post("3d8+777", "gm_only");
    await t.render().rollDice("3d8+777");
    await t.draft("/w owl Secret [[3d4+88]]").onSubmitCommand("inline");
    await t.draft("/r d8+@ask.secret").onSubmitCommand();
    await t.draft("/r 8d6+91").onSubmitCommand();
    const records = [...memory].filter(([key]) => key.includes("otte:preference:dice-formulas:"));
    expect(records).toHaveLength(1);
    expect(JSON.parse(records[0]![1])).toEqual(["5d10>=8", "4dF+2"]);
    hooks.values.length = 0;
    expect(t.render().rail.recentDiceCount).toBe(2);
    expect(t.render().rail.savedDiceFormulas[0]).toBe("5d10>=8");
    for (let n = 1; n <= 13; n++) {
      post(n + "d6");
      await t.draft("/r " + n + "d6").onSubmitCommand();
    }
    expect(t.render().rail.recentDiceCount).toBe(12);
    expect(t.render().rail.savedDiceFormulas[0]).toBe("13d6");
    expect(t.render().rail.savedDiceFormulas.filter((item) => item === "2d6")).toHaveLength(1);
    expect(t.render().rail.savedDiceFormulas).not.toContain("5d10>=8");
    t.selection.current.userId = "owl";
    expect(t.render().rail.savedDiceFormulas).not.toContain("13d6");
    t.selection.current.userId = t.userId;
    t.snapshot().members[0]!.permissions = [];
    expect(t.render().rail.recentDiceCount).toBe(0);
  });

  it("recovers plain drafts for this seat without posting and removes them after a confirmed delivery", async () => {
    const memory = deviceStorage();
    const t = table(false, true);
    const text = "I open [[1d6]] doors";
    expect(t.draft(text).chatDraftStatus).toBe("saved");
    expect(memory.size).toBe(1);
    hooks.values.length = 0;
    expect(t.render().rail).toMatchObject({ command: text, chatDraftStatus: "restored" });
    expect(t.post).not.toHaveBeenCalled();
    t.selection.current.userId = "owl";
    expect(t.render().rail.command).toBe("");
    t.selection.current.userId = t.userId;
    const pending = t.render().rail.onSubmitCommand();
    t.draft("My next draft");
    await pending;
    hooks.values.length = 0;
    expect(t.render().rail.command).toBe("My next draft");
    await t.render().rail.onSubmitCommand();
    expect(memory.size).toBe(0);
    expect(t.render().rail.command).toBe("");
  });

  it.each([false, true])("transfers a saved draft to the tab receipt and restores only unchanged text on rejection (edited %s)", async (edited) => {
    const memory = deviceStorage();
    const t = table(false, true);
    const text = "I see [[1d6]] light signals";
    const newer = "Hide in the trees";
    let reject!: () => void;
    t.post.mockImplementationOnce(async (_, options) => {
      const restore = options.takeDraft!();
      await new Promise<void>(resolve => { reject = resolve; });
      restore!();
      throw new Error("Rejected");
    });
    const send = t.draft(text).onSubmitCommand("inline");
    expect(t.render().rail.command).toBe(text);
    expect(memory.size).toBe(0);
    if (edited) t.draft(newer);
    reject();
    await expect(send).rejects.toThrow("Rejected");
    hooks.values.length = 0;
    expect(t.render().rail.command).toBe(edited ? newer : text);
    await t.draft("Private reply", t.first).onSubmitCommand();
    expect(t.post.mock.calls.at(-1)![1].takeDraft).toBeUndefined();
  });

  it("restores an oversized paste verbatim and validates the parsed body before handing it to the outbox", async () => {
    const memory = deviceStorage();
    const t = table(false, true);
    const body = "x".repeat(4096);
    const pasted = body + "y";
    expect(t.draft(pasted).chatDraftStatus).toBe("saved");
    hooks.values.length = 0;
    expect(t.render().rail).toMatchObject({ command: pasted, chatDraftStatus: "restored" });
    await t.render().rail.onSubmitCommand();
    expect(t.post).not.toHaveBeenCalled();
    expect(t.status).toHaveBeenCalledWith(expect.stringContaining("4096"));
    expect(t.render().rail.command).toBe(pasted);
    t.draft(body + "\n");
    hooks.values.length = 0;
    expect(t.render().rail.command).toBe(body + "\n");
    await t.render().rail.onSubmitCommand();
    expect(t.post.mock.calls[0]?.[0].data).toMatchObject({ body });
    expect(memory.size).toBe(0);
    await t.draft("/me " + body).onSubmitCommand();
    expect(t.post.mock.calls[1]?.[0].data).toMatchObject({ body, type: "emote" });
    await t.draft("/gm " + pasted).onSubmitCommand();
    expect(t.post).toHaveBeenCalledTimes(2);
    expect(memory.size).toBe(0);
  });

  it("keeps edits over the device limit in memory, resumes saving and still clears the copy on a private command", () => {
    const memory = deviceStorage();
    const t = table(false, true);
    const text = "p".repeat(20_001);
    t.draft("Earlier draft");
    const previous = [...memory.values()];
    expect(t.draft(text)).toMatchObject({ command: text, chatDraftStatus: "failed" });
    expect([...memory.values()]).toEqual(previous);
    expect(t.draft(text.slice(1)).chatDraftStatus).toBe("saved");
    hooks.values.length = 0;
    expect(t.render().rail.command).toBe(text.slice(1));
    t.draft(text);
    t.draft("/gm " + text);
    expect(memory.size).toBe(0);
    t.draft("Sensitive");
    expect(memory.size).toBe(0);
  });

  it("never stores private text or restores replies as public after a reload", () => {
    const memory = deviceStorage();
    const t = table(false, true);
    t.draft("Public");
    const whisper = t.draft('/w "Blue Owl" Secret');
    expect(whisper.commandAudience).toEqual({ visibility: "whisper", recipientUserIds: ["owl"] });
    expect(memory.size).toBe(0);
    t.draft("Secret");
    expect(memory.size).toBe(0);
    t.draft("");
    t.draft("Public again");
    expect(memory.size).toBe(1);
    t.draft("/gm Private");
    expect(memory.size).toBe(0);
    hooks.values.length = 0;
    expect(t.render().rail.command).toBe("");
    Object.assign(t.first, { userId: "owl", visibility: "whisper", recipientUserIds: [t.userId] });
    t.render().rail.onReplyToMessage(t.first);
    expect(t.draft("Reply secret").replyAudience).toMatchObject({ visibility: "whisper" });
    expect(memory.size).toBe(0);
    hooks.values.length = 0;
    expect(t.render().rail.command).toBe("");
    t.draft("Public");
    t.snapshot().members[0]!.permissions = [];
    expect(t.render().rail.command).toBe("");
    expect(t.render().rail.tableDraftKey).toBeUndefined();
    expect(t.render().rail.deckDraftKey).toBeUndefined();
    hooks.values.length = 0;
    const demo = table(true, true);
    demo.draft("Demo");
    expect([...memory.values()].join()).not.toContain("Demo");
  });

  it("sends bracketed prose literally unless the author confirms an inline roll with the previewed audience", async () => {
    const t = table();
    const text = "I light [[2d6+1]] lanterns.";
    const draft = t.draft(text);
    expect(draft.inlinePreview).toEqual({ formula: "2d6+1", audience: { visibility: "public", recipientUserIds: [] } });
    await draft.onSubmitCommand();
    expect(t.post.mock.calls[0]![0].data).toMatchObject({ body: text, visibility: "public" });
    expect(t.post.mock.calls[0]![0].data).not.toHaveProperty("inlineRoll");
    Object.assign(t.first, { userId: "owl", visibility: "whisper", recipientUserIds: [t.userId] });
    const reply = t.draft("/me " + text, t.first);
    const audience = { visibility: "whisper", recipientUserIds: ["owl"] };
    expect(reply.inlinePreview).toEqual({ formula: "2d6+1", audience });
    const pending = reply.onSubmitCommand("inline");
    t.draft("My next reply");
    await pending;
    expect(t.post.mock.calls[1]![0]).toEqual({ kind: "chat", data: {
      campaignId: t.campaignId, type: "emote", body: text, ...audience, inlineRoll: true, replyToMessageId: t.first.id,
    } });
    expect(t.render().rail).toMatchObject({ command: "My next reply", replyTarget: t.first });
    t.render().resetComposer();
    await t.draft("/gm " + text).onSubmitCommand("inline");
    expect(t.post.mock.calls[2]![0].data).toMatchObject({ body: text, inlineRoll: true, visibility: "gm_only" });
    await t.draft('/w "Blue Owl" ' + text).onSubmitCommand("inline");
    expect(t.post.mock.calls[3]![0].data).toMatchObject({ body: text, inlineRoll: true, ...audience });
  });

  it("refuses a malformed or ambiguous inline request without switching to another action", async () => {
    const t = table();
    for (const text of ["[[d20]] [[d6]]", "/w Blue [[d6]]", "/r [[1d20]]", "/macro [[1d20]]", "plain text"]) {
      await t.draft(text).onSubmitCommand("inline");
      expect(t.render().rail.command).toBe(text);
    }
    expect(t.post).not.toHaveBeenCalled();
    expect(t.macroDesk.command).not.toHaveBeenCalled();
    expect(t.reveal).not.toHaveBeenCalled();
  });

  it("resolves a local inline message and its result in the same demo update", async () => {
    const t = table(true);
    await t.draft("/gm [[d6]] shadows", t.first).onSubmitCommand("inline");
    const message = t.snapshot().chat.at(-1)!;
    const roll = t.snapshot().rolls.at(-1)!;
    expect(message).toMatchObject({ inlineRollAt: 0, body: roll.total + " shadows", rollId: roll.id, type: "gm",
      visibility: "gm_only", replyToMessageId: t.first.id });
    expect(roll).toMatchObject({ formula: "d6", label: "Inline roll", visibility: "gm_only" });
    expect(roll).not.toHaveProperty("fairness");
    expect(message).not.toHaveProperty("inlineRoll");
    expect(t.reveal).toHaveBeenCalledOnce();
    await expect(t.render().rail.onEditMessage(message, "9 shadows")).rejects.toThrow("cannot be edited");
    expect(t.post).not.toHaveBeenCalled();
  });

  it("opens a private companion request only in an empty composer and never sends it", () => {
    const t = table();
    vi.stubGlobal("document", { activeElement: null });
    t.draft("Unfinished scene");
    expect(t.render().beginChatDraft("gm", "Request an owl")).toBe(false);
    expect(t.render().rail.command).toBe("Unfinished scene");
    t.render().resetComposer();
    expect(t.render().beginChatDraft("gm", "Request an owl")).toBe(true);
    expect(t.render().rail.command).toBe("/gm Request an owl");
    expect(t.post).not.toHaveBeenCalled();
  });

  it("starts unsent GM and emote drafts without replacing a pending message or reply", () => {
    const t = table();
    vi.stubGlobal("document", { activeElement: null });
    t.render().beginChatDraft("gm");
    expect(t.render().rail.command).toBe("/gm ");
    expect(t.render().rail.onDraftReady).toBeDefined();
    t.draft("A note for the group");
    t.render().beginChatDraft("gm");
    expect(t.render().rail.command).toBe("A note for the group");
    expect(t.render().rail.onDraftReady).toBeUndefined();
    t.draft("", t.first);
    t.render().beginChatDraft("emote");
    expect(t.render().rail).toMatchObject({ command: "", replyTarget: t.first });
    t.render().resetComposer();
    t.render().beginChatDraft("emote");
    expect(t.render().rail.command).toBe("/me ");
    expect(t.render().rail.onDraftReady).toBeDefined();
    expect(t.post).not.toHaveBeenCalled();
  });

  it("focuses a shortcut draft once when chat mounts late, unless the player moved on", () => {
    const t = table();
    const page = { activeElement: {}, body: {} };
    vi.stubGlobal("document", page);
    const box = { value: "/gm ", closest: () => null, focus: vi.fn(), setSelectionRange: vi.fn() } as unknown as HTMLTextAreaElement;
    t.render().beginChatDraft("gm");
    const ready = t.render().rail.onDraftReady!;
    expect(box.focus).not.toHaveBeenCalled();
    ready(box);
    ready(box);
    expect(box.focus).toHaveBeenCalledOnce();
    expect(box.setSelectionRange).toHaveBeenCalledWith(4, 4);
    expect(t.render().rail.onDraftReady).toBeUndefined();

    t.render().resetComposer();
    t.render().beginChatDraft("gm");
    page.activeElement = {};
    t.render().rail.onDraftReady!(box);
    expect(box.focus).toHaveBeenCalledOnce();
    t.render().resetComposer();
    t.render().beginChatDraft("gm");
    const stale = t.render().rail.onDraftReady!;
    t.selection.current.userId = "other";
    stale(box);
    expect(box.focus).toHaveBeenCalledOnce();
    expect(t.post).not.toHaveBeenCalled();
  });

  it("keeps chat and tray retries independent and cancels both through the workspace", async () => {
    deviceStorage();
    const t = table(false, true);
    const chat = () => t.draft("I check the door").onSubmitCommand();
    const tray = () => t.render().rollDice("1d8");
    t.post.mockRejectedValueOnce(new Error("chat interrupted")).mockRejectedValueOnce(new Error("roll interrupted"));
    await expect(chat()).rejects.toThrow("chat interrupted");
    await expect(tray()).rejects.toThrow("roll interrupted");

    // Retry both after interleaving them. Only a completed post retires its key.
    await chat();
    await tray();
    const fresh = Promise.all([chat(), tray()]);
    const calls = t.post.mock.calls;
    expect(calls.map(([action]) => action.kind)).toEqual(["chat", "roll", "chat", "roll", "chat", "roll"]);
    const keys = calls.map(([, options]) => options.idempotencyKey);
    for (const key of keys) expect(key).toMatch(/^append:[a-f0-9-]{36}$/);
    expect(keys.slice(2, 4)).toEqual(keys.slice(0, 2));
    expect(new Set(keys).size).toBe(4);
    const signals = calls.map(([, options]) => options.signal?.aborted);
    expect(signals).toEqual([false, false, false, false, false, false]);
    t.abort();
    await fresh;
    expect(calls.map(([, options]) => options.signal?.aborted)).toEqual([false, false, false, false, true, true]);
  });

  it("sends tray and slash rolls through the outbox with separate retry scopes and clear-on-success drafts", async () => {
    const t = table();
    const roll = blankCanvasTableRoll({ id: "roll", campaignId: t.campaignId, userId: t.userId }, "1d20", "public", "Table roll");
    t.post.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(roll);
    await expect(t.draft("/r 1d20", t.first).onSubmitCommand()).rejects.toThrow("offline");
    expect(t.render().rail.command).toBe("/r 1d20");
    expect(t.render().rail.replyTarget).toBe(t.first);
    await t.render().rail.onSubmitCommand();
    const attempt = t.post.mock.calls[0]![1].idempotencyKey;
    expect(attempt).toMatch(/^append:[a-f0-9-]{36}$/);
    expect(t.post).toHaveBeenLastCalledWith({
      kind: "roll", data: { campaignId: t.campaignId, visibility: "public", label: "Table roll", formula: "1d20" }
    }, { signal: expect.any(AbortSignal), idempotencyKey: attempt });
    expect(t.render().rail).toMatchObject({ command: "", replyTarget: undefined });
    expect(t.reveal).toHaveBeenCalledExactlyOnceWith(roll, "Rolled " + roll.total);
    expect(t.refreshTable).toHaveBeenCalledExactlyOnceWith(false);
    await t.draft("/r 1d20").onSubmitCommand();
    expect(t.post.mock.calls[2]![1].idempotencyKey).not.toBe(attempt);
    expect(t.status).toHaveBeenCalledWith("Roll queued for reconnection");
    t.draft("Keep my text", t.second);
    await t.render().rollDice("  2d6  ", "Local label only");
    expect(t.post).toHaveBeenLastCalledWith({
      kind: "roll", data: { campaignId: t.campaignId, visibility: "gm_only", formula: "2d6", label: "Table roll" }
    }, expect.objectContaining({ idempotencyKey: expect.stringMatching(/^append:[a-f0-9-]{36}$/) }));
    expect(t.post.mock.calls.at(-1)![1].idempotencyKey).not.toBe(attempt);
    expect(t.render().rail).toMatchObject({ command: "Keep my text", replyTarget: t.second });
    expect(t.refreshTable).toHaveBeenCalledOnce();
  });

  it("rejects ambiguous whispers and queues a reply only to the selected member, preserving any newer draft", async () => {
    const t = table();
    await t.draft("/w Blue secret", t.first).onSubmitCommand();
    expect(t.status).toHaveBeenCalledWith('No whisper recipient matched "Blue"');
    expect(t.post).not.toHaveBeenCalled();
    expect(t.render().rail.command).toBe("/w Blue secret");
    const pending = t.draft('/w "Blue Owl" secret').onSubmitCommand();
    t.draft("New subject", t.second);
    await pending;
    expect(t.post).toHaveBeenCalledExactlyOnceWith({
      kind: "chat", data: { campaignId: t.campaignId, type: "whisper", visibility: "whisper", body: "secret",
        recipientUserIds: ["owl"], replyToMessageId: t.first.id }
    }, expect.objectContaining({ idempotencyKey: expect.stringMatching(/^append:[a-f0-9-]{36}$/) }));
    expect(t.render().rail).toMatchObject({ command: "New subject", replyTarget: t.second });
    expect(t.status).toHaveBeenLastCalledWith("Message queued for reconnection");
    t.post.mockResolvedValueOnce(t.first);
    await t.render().rail.onSubmitCommand();
    expect(t.render().rail).toMatchObject({ command: "", replyTarget: undefined });
    expect(t.refreshTable).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("keeps private replies with the original seats by ID, including drafts changed during an offline send", async () => {
    const t = table();
    Object.assign(t.first, { userId: "owl", visibility: "whisper", recipientUserIds: [t.userId, "bird"] });
    const group = t.draft("First draft", t.first);
    const audience = { visibility: "whisper", recipientUserIds: ["bird", "owl"] };
    expect(group.replyAudience).toEqual(audience);
    const pending = group.onSubmitCommand();
    t.draft("A new secret");
    await pending;
    expect(t.post.mock.calls[0]![0]).toEqual({
      kind: "chat", data: { campaignId: t.campaignId, ...audience, type: "whisper", body: "First draft", replyToMessageId: t.first.id },
    });
    t.render().rail.onReplyToMessage(t.second);
    expect(t.render().rail).toMatchObject({ command: "A new secret", replyTarget: t.first, replyAudience: audience });
    const direct = t.draft('/w "Blue Owl" A quieter reply');
    expect(direct.replyAudience).toEqual({ ...audience, recipientUserIds: ["owl"] });
    await direct.onSubmitCommand();
    expect(t.post.mock.calls[1]![0].data).toMatchObject({ ...audience, recipientUserIds: ["owl"], body: "A quieter reply" });
    expect(t.render().rail.replyTarget).toBeUndefined();
    Object.assign(t.second, { visibility: "whisper", recipientUserIds: ["bird"] });
    await t.draft("/me nods", t.second).onSubmitCommand();
    expect(t.post.mock.calls[2]![0].data).toMatchObject({ visibility: "whisper", recipientUserIds: ["bird"], type: "emote" });
  });

  it("addresses another author's GM note directly and keeps one's own notes in the GM channel", async () => {
    const t = table();
    Object.assign(t.first, { userId: "owl", visibility: "gm_only" });
    Object.assign(t.second, { visibility: "gm_only" });
    await t.draft("I can help.", t.first).onSubmitCommand();
    expect(t.post.mock.calls[0]![0].data).toMatchObject({ type: "whisper", visibility: "whisper", recipientUserIds: ["owl"] });
    await t.draft("/gm Check the door first", t.first).onSubmitCommand();
    await t.draft("My own note", t.second).onSubmitCommand();
    for (const [action] of t.post.mock.calls.slice(1)) expect(action.data).toMatchObject({ visibility: "gm_only", recipientUserIds: [] });
  });

  it("blocks broader audiences, lost recipients, unthreaded rolls and vanished parents without erasing text", async () => {
    const t = table();
    Object.assign(t.first, { userId: "owl", visibility: "whisper", recipientUserIds: [t.userId] });
    for (const command of ["/gm A secret", "/w bird A secret", "/r 1d6", "/gmroll 1d6", "/macro Secret"]) {
      const action = t.draft(command, t.first);
      expect(action.replyAudience).toMatchObject({ error: expect.any(String) });
      await action.onSubmitCommand();
      expect(t.render().rail.command).toBe(command);
    }
    t.snapshot().members.find((member) => member.user.id === "owl")!.active = false;
    await t.draft("A secret").onSubmitCommand();
    expect(t.status).toHaveBeenLastCalledWith(expect.stringContaining("chat access"));
    t.snapshot().chat = [t.second];
    const blocked = t.render().rail;
    expect(blocked.replyTarget).toBeUndefined();
    expect(blocked.replyAudience).toMatchObject({ error: expect.stringContaining("unavailable") });
    await blocked.onSubmitCommand();
    expect(t.post).not.toHaveBeenCalled();
    expect(t.macroDesk.command).not.toHaveBeenCalled();
    expect(t.render().rail.command).toBe("A secret");
    blocked.onClearReply();
    expect(t.render().rail.replyAudience).toBeUndefined();
  });

  it("preserves reviewed macros, their audience and drafts typed after the review opened", async () => {
    const t = table();
    await t.draft("/gmroll 1d20+@dex", t.second).onSubmitCommand();
    const { controls } = t.macroDesk;
    expect(controls.reviewFormula).toHaveBeenCalledWith("1d20+@dex", "gm_only", expect.any(Function));
    const completed = controls.reviewFormula.mock.calls[0]![2]!;
    expect(t.render().rail.command).toContain("@dex");
    t.draft("New text", t.first);
    completed();
    expect(t.render().rail).toMatchObject({ command: "New text", replyTarget: t.first });
    await t.draft("/macro Sunset").onSubmitCommand();
    expect(t.macroDesk.command).toHaveBeenCalledWith("Sunset");
    expect(t.render().rail).toMatchObject({ command: "", replyTarget: t.first });
    await t.render().rail.onSaveDiceFormula();
    expect(controls.create).toHaveBeenCalledOnce();
    await t.render().rollDice("/gmroll 2d10");
    expect(controls.reviewFormula).toHaveBeenLastCalledWith("/gmroll 2d10", "gm_only", undefined);
    expect(t.post).not.toHaveBeenCalled();
  });

  it("keeps every trial roll and edit in the demo snapshot without writing to live chat or macros", async () => {
    const t = table(true);
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    await t.draft("/gmroll 1d6", t.first).onSubmitCommand();
    await t.render().rollDice("1d20+3", "Valen · Strength Check");
    expect(t.snapshot().rolls.map(({ label }) => label)).toEqual(["Table roll", "Valen · Strength Check"]);
    expect(t.snapshot().chat.slice(-2)).toMatchObject([
      { visibility: "gm_only", rollId: t.snapshot().rolls[0]!.id, replyToMessageId: t.first.id },
      { visibility: "gm_only", rollId: t.snapshot().rolls[1]!.id, sceneId: t.selection.current.sceneId }
    ]);
    expect(t.reveal).toHaveBeenCalledTimes(2);
    await t.draft("/me tries a key", t.second).onSubmitCommand();
    const message = t.snapshot().chat.at(-1)!;
    expect(message).toMatchObject({ type: "emote", body: "tries a key", replyToMessageId: t.second.id });
    const { rail } = t.render();
    await rail.onEditMessage(message, "tests a key");
    await rail.onModerateMessage(message, "reviewed");
    expect(t.snapshot().chat.at(-1)).toMatchObject({ body: "tests a key", moderationStatus: "reviewed" });
    await rail.onDeleteMessage(message);
    expect(t.snapshot().chat).toHaveLength(4);
    await rail.onSaveDiceFormula();
    expect(t.render().rail.savedDiceFormulas[0]).toBe("1d12");
    await expect(rail.onTableMutation({ kind: "draw", tableId: "one", visibility: "public" })).rejects.toThrow("campaign");
    await expect(rail.onCardDeckMutation({ kind: "delete", deckId: "one", expectedUpdatedAt: "1" })).rejects.toThrow("campaign");
    await expect(t.render().exportChatHistory("json")).rejects.toThrow("campaign");
    expect(t.post).not.toHaveBeenCalled();
    expect(t.refreshTable).not.toHaveBeenCalled();
    expect(t.macroDesk.controls.create).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it("drops cancelled responses and keeps drafts scoped to the campaign and user", async () => {
    const t = table();
    const original = t.draft("/gm concealed", t.first);
    t.post.mockResolvedValueOnce(t.first);
    const pending = original.onSubmitCommand();
    t.selection.current.userId = "other";
    t.abort();
    await pending;
    expect(t.post.mock.calls[0]![1].signal?.aborted).toBe(true);
    expect(t.refreshTable).not.toHaveBeenCalled();
    expect(t.render().rail).toMatchObject({ command: "", replyTarget: undefined });
    await expect(original.onSubmitCommand()).rejects.toThrow("campaign or account changed");
    await expect(original.onTableMutation({ kind: "draw", tableId: "one", visibility: "public" })).rejects.toThrow("changed");
    await expect(original.onCardDeckMutation({ kind: "delete", deckId: "one", expectedUpdatedAt: "1" })).rejects.toThrow("changed");
    t.draft("player text");
    t.selection.current.campaignId = "elsewhere";
    expect(t.render().rail.command).toBe("");
    expect(t.post).toHaveBeenCalledOnce();
  });

  it("keeps typing during a delayed whisper edit separate from the composer and off this device", async () => {
    const storage = deviceStorage();
    const t = table(false, true);
    t.first.visibility = "whisper";
    t.first.recipientUserIds = ["owl"];
    t.draft("unfinished public draft");
    const before = [...storage];
    const saved = { ...t.first, body: "hidden door", updatedAt: new Date(Date.parse(t.first.updatedAt) + 1).toISOString() };
    const final = { ...saved, body: "hidden door upstairs", updatedAt: new Date(Date.parse(saved.updatedAt) + 1).toISOString() };
    let release!: (message: ChatMessage) => void;
    const patch = vi.spyOn(api, "apiPatch").mockImplementationOnce(() => new Promise<ChatMessage>((resolve) => { release = resolve; }))
      .mockResolvedValueOnce(final);
    t.edit().open();
    t.edit().change(saved.body);
    const pending = t.edit().save();
    t.edit().change(final.body);
    t.edit().cancel();
    await t.edit().save();
    expect(t.edit().draft).toMatchObject({ saving: true, body: final.body });
    release(saved);
    await pending;
    expect(t.edit().draft).toMatchObject({ original: saved, body: final.body, status: expect.stringContaining("unsaved") });
    expect(patch).toHaveBeenCalledOnce();
    await t.edit().save();
    expect(patch.mock.calls[1]![1]).toEqual({ body: final.body, expectedUpdatedAt: saved.updatedAt });
    expect(t.edit().draft).toBeUndefined();
    expect(t.render().rail.command).toBe("unfinished public draft");
    expect([...storage]).toEqual(before);
    expect(t.post).not.toHaveBeenCalled();
  });

  it("requires explicit review after a stale edit and preserves text if a retry fails or cannot be verified", async () => {
    const t = table();
    const newer = { ...t.first, body: "another tab", updatedAt: new Date(Date.parse(t.first.updatedAt) + 1).toISOString() };
    const patch = vi.spyOn(api, "apiPatch").mockImplementationOnce(async () => {
      t.snapshot().chat[0] = newer;
      throw new api.ApiError("conflict", 409, { code: "stale_write" }, "");
    }).mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce({ ...newer, body: "different" });
    t.edit().open();
    t.edit().change("my notes");
    await t.edit().save();
    expect(t.edit()).toMatchObject({ stale: true, canSave: false, draft: { original: t.first, body: "my notes" } });
    await t.edit().save();
    t.edit().keep();
    expect(patch).toHaveBeenCalledOnce();
    expect(t.edit()).toMatchObject({ canSave: true, draft: { original: newer, body: "my notes" } });
    await t.edit().save();
    expect(t.edit().draft).toMatchObject({ body: "my notes", status: expect.stringContaining("Offline") });
    await t.edit().save();
    expect(t.edit().draft).toMatchObject({ body: "my notes", status: expect.stringContaining("confirm") });
    expect(t.snapshot().chat[0]).toBe(newer);
    t.snapshot().chat[0] = { ...newer, visibility: "gm_only" };
    t.edit().keep();
    expect(t.edit()).toMatchObject({ stale: true, canReview: false, canSave: false, draft: { body: "my notes" } });
  });

  it("pins edits to the reviewed revision and uses separate stable keys for deletion and moderation", async () => {
    const t = table();
    const { rail } = t.render();
    const latest = { ...t.first, updatedAt: "2026-12-20T00:00:00.000Z" };
    t.snapshot().chat[0] = latest;
    const edited = { ...latest, body: "edited", updatedAt: "2026-12-20T00:01:00.000Z" };
    const patch = vi.spyOn(api, "apiPatch").mockRejectedValueOnce(new Error("late")).mockResolvedValue(edited);
    const remove = vi.spyOn(api, "apiDelete").mockResolvedValue(edited);
    await expect(rail.onEditMessage({ ...t.first, userId: "other" }, "edited")).rejects.toThrow("your own");
    await expect(rail.onEditMessage(t.first, "edited")).rejects.toThrow("changed");
    expect(patch).not.toHaveBeenCalled();
    await expect(rail.onEditMessage(latest, "edited")).rejects.toThrow("late");
    await rail.onEditMessage(latest, "edited");
    expect(t.snapshot().chat[0]).toBe(edited);
    const key = patch.mock.calls[0]![2]!.idempotencyKey;
    expect(key).toMatch(/^shared:chat:edit:one:/);
    expect(patch).toHaveBeenLastCalledWith("/api/v1/chat/messages/one", { body: "edited", expectedUpdatedAt: latest.updatedAt },
      expect.objectContaining({ idempotencyKey: key }));
    await rail.onModerateMessage(t.first, "follow_up");
    expect(patch).toHaveBeenLastCalledWith("/api/v1/chat/messages/one/moderation", { moderationStatus: "follow_up", expectedUpdatedAt: edited.updatedAt },
      expect.objectContaining({ idempotencyKey: expect.stringMatching(/^shared:chat:moderate:one:/) }));
    await rail.onDeleteMessage(t.first);
    expect(remove).toHaveBeenLastCalledWith("/api/v1/chat/messages/one?expectedUpdatedAt=" + encodeURIComponent(edited.updatedAt),
      expect.objectContaining({ idempotencyKey: expect.stringMatching(/^shared:chat:delete:one:/) }));
    expect(t.refreshTable.mock.calls).toEqual([[false], [true]]);
  });

  it("binds collection drafts to the reviewed seat before sending and before clearing on success", async () => {
    const t = table(false, true);
    const { rail } = t.render();
    const applied = vi.fn();
    const seat = t.snapshot().members[0]!;
    const post = vi.spyOn(api, "apiPost");
    const creation = { idempotencyKey: newCreationKey(), draftKey: rail.deckDraftKey!, replayOnly: false };
    const deck: CardDeckInput = { name: "Test", back: "jade", contents: { kind: "standard", jokers: false }, visibility: "public", allowPlayerDraw: true };
    const create = () => rail.onCardDeckMutation({ kind: "create", input: deck, creation }, applied);
    t.snapshot().membershipScope = { userId: t.userId, campaignId: t.campaignId, sessionEpoch: api.getSessionTransportEpoch() + 1 };
    await expect(create()).rejects.toThrow("seat changed");
    t.snapshot().membershipScope!.sessionEpoch = api.getSessionTransportEpoch();
    const original = seat.id;
    seat.id = "reissued";
    await expect(create()).rejects.toThrow("seat changed");
    seat.id = original;
    expect(post).not.toHaveBeenCalled();
    const input = { name: "Gifts", category: "loot" as const, entries: [{ text: "Ruby", weight: 1 }], visibility: "public" as const };
    post.mockImplementationOnce(async () => {
      seat.permissions = ["chat.read"];
      return { ...input, campaignId: t.campaignId, id: "saved", updatedAt: "1" };
    });
    await expect(rail.onTableMutation({ kind: "create", input, creation: { ...creation, draftKey: rail.tableDraftKey! } }, applied))
      .rejects.toThrow("seat changed");
    expect(post).toHaveBeenCalledTimes(1);
    expect(applied).not.toHaveBeenCalled();
    expect(t.invalidate).not.toHaveBeenCalled();
  });

  it("keeps a deleted draw out of chat when the first HTTP response arrives late", async () => {
    const t = table(false, true);
    const draw = { ...t.first, id: "outcome", body: "Moonstone", rollableTableId: "loot" };
    vi.spyOn(api, "apiPost").mockImplementationOnce(async () => {
      t.snapshot().chat.push(draw);
      t.snapshot().chat = t.snapshot().chat.filter(message => message.id !== draw.id);
      return draw;
    });
    await t.render().rail.onTableMutation({ kind: "draw", tableId: "loot", visibility: "public" });
    expect(t.refreshTable).toHaveBeenCalledExactlyOnceWith(true);
    expect(t.snapshot().chat).not.toContainEqual(draw);
    expect(t.invalidate).not.toHaveBeenCalled();
  });

  it("distinguishes a confirmed draw from a failed chat refresh without inserting its receipt", async () => {
    const t = table(false, true);
    const draw = { ...t.first, id: "outcome", body: "Moonstone", rollableTableId: "loot" };
    vi.spyOn(api, "apiPost").mockResolvedValueOnce(draw);
    t.refreshTable.mockRejectedValueOnce(new Error("offline"));
    await t.render().rail.onTableMutation({ kind: "draw", tableId: "loot", visibility: "public" });
    expect(t.status).toHaveBeenCalledWith(expect.stringMatching(/Draw confirmed.*Refresh/));
    expect(t.snapshot().chat).not.toContainEqual(draw);
  });

  it.each([false, true])("reconciles a replayed draw after deletion (missed delete event: %s)", async (missedDeletion) => {
    const t = table(false, true);
    const draw = { ...t.first, id: "outcome", body: "Moonstone", rollableTableId: "loot" };
    const post = vi.spyOn(api, "apiPost").mockRejectedValueOnce(new Error("lost response"))
      .mockImplementationOnce(async (_path, _body, options) => { options?.onReplay?.(); return draw; });
    const submit = () => t.render().rail.onTableMutation({ kind: "draw", tableId: "loot", visibility: "public" });
    await expect(submit()).rejects.toThrow("lost response");
    if (missedDeletion) t.snapshot().chat.push(draw);
    t.refreshTable.mockImplementationOnce(async () => {
      t.snapshot().chat = t.snapshot().chat.filter(message => message.id !== draw.id);
      return t.snapshot();
    });
    await submit();
    const key = post.mock.calls[0]![2]!.idempotencyKey;
    expect(key).toBeTruthy();
    expect(post.mock.calls[1]![2]!.idempotencyKey).toBe(key);
    expect(t.refreshTable).toHaveBeenCalledExactlyOnceWith(true);
    expect(t.snapshot().chat).not.toContainEqual(draw);
    expect(t.invalidate).not.toHaveBeenCalled();
  });

  it("recovers a missed live draw from the current snapshot and ignores a private receipt after losing access", async () => {
    const t = table(false, true);
    const draw = { ...t.first, id: "outcome", body: "Moonstone", rollableTableId: "loot" };
    const live = { ...draw };
    const post = vi.spyOn(api, "apiPost").mockResolvedValueOnce(draw);
    t.refreshTable.mockImplementationOnce(async () => {
      t.snapshot().chat.push(live);
      return t.snapshot();
    });
    const { rail } = t.render();
    await rail.onTableMutation({ kind: "draw", tableId: "loot", visibility: "public" });
    expect(t.snapshot().chat.at(-1)).toBe(live);
    const applied = vi.fn();
    const hidden = { ...draw, id: "hidden", visibility: "gm_only" };
    for (const permissions of [["chat.read"], ["campaign.update"]] as const) {
      post.mockImplementationOnce(async () => {
        t.snapshot().members[0]!.permissions = [...permissions];
        return hidden;
      });
      await rail.onTableMutation({ kind: "draw", tableId: "loot", visibility: "gm_only" }, applied);
    }
    expect(t.snapshot().chat).not.toContainEqual(hidden);
    expect(applied).not.toHaveBeenCalled();
    expect(t.refreshTable).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("uses live private draws without a snapshot reload and applies seat-checked card decks", async () => {
    const t = table(false, true);
    const { rail } = t.render();
    const draw = { ...t.first, id: "outcome", visibility: "gm_only" as const, body: "Moonstone", rollableTableId: "loot" };
    const live = { ...draw };
    const apiPost = vi.spyOn(api, "apiPost").mockImplementationOnce(async () => {
      setTimeout(() => t.snapshot().chat.push(live), 0);
      return draw;
    });
    await rail.onTableMutation({ kind: "draw", tableId: "loot", visibility: "gm_only" });
    expect(t.snapshot().chat.at(-1)).toBe(live);
    expect(t.snapshot().chat.filter(message => message.id === draw.id)).toHaveLength(1);
    expect(t.refreshTable).not.toHaveBeenCalled();
    const input: CardDeckInput = {
      name: "Court", visibility: "gm_only", allowPlayerDraw: false, back: "indigo", contents: { kind: "standard", jokers: false }
    };
    const deck: CardDeck = {
      ...input, id: "deck", campaignId: t.campaignId, viewerUserId: t.userId, kind: input.contents.kind,
      size: 52, drawCount: 52, hand: [], handCounts: [], table: [], discard: [], createdAt: "1", updatedAt: "1"
    };
    apiPost.mockResolvedValueOnce(deck);
    const applied = vi.fn();
    await rail.onCardDeckMutation({ kind: "create", input }, applied);
    expect(applied).toHaveBeenCalledExactlyOnceWith("deck");
    expect(t.snapshot().cardDecks).toEqual([deck]);
    expect(t.invalidate).toHaveBeenCalledTimes(1);
    expect(t.post).not.toHaveBeenCalled();
  });
});

function deviceStorage() {
  const memory = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, value),
    removeItem: (key: string) => memory.delete(key),
  };
  vi.stubGlobal("localStorage", localStorage);
  vi.stubGlobal("window", { crypto: globalThis.crypto, localStorage });
  return memory;
}
