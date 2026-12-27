import type { ChatMessage, DiceRoll } from "@open-tabletop/core";
import { useMemo, useState } from "react";
import { apiChatExport, apiDelete, apiPatch, getSessionTransportEpoch, type CampaignMemberInfo, type Snapshot } from "./api.js";
import { blankCanvasPost } from "./blank-canvas-demo.js";
import { submitCardDeckMutation } from "./card-deck-actions.js";
import { chatBodyError, parseChatCommand } from "./chat-command.js";
import { inlineRollPreview } from "./chat-inline-roll.js";
import type { ChatRailProps } from "./chat-rail.js";
import { chatAudience } from "./chat-recipient.js";
import { chatSpeakers, reviewSpeaker } from "./chat-speaker.js";
import type { CollectionCreation } from "./creation-receipt.js";
import type { MacroControls } from "./dice-macro-state.js";
import { submitTableMutation } from "./rollable-table-actions.js";
import { tableLinkIndex, type TableSources } from "./rollable-table-links.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import { downloadBlob, titleCaseLabel } from "./sheet-format.js";
import { plainDraft, tableControlsKey, tableDraftKey, useDiceFormulas, validChatDraft, type ChatDraft } from "./table-device.js";
import type { TableOutbox } from "./table-outbox.js";
import type { OutboundAction } from "./table-outbox-store.js";
import { activeTableSeat } from "./table-seat.js";
import { sameEditRevision, sameEditTarget } from "./use-chat-message-edit.js";
import { useDeviceDraft } from "./use-device-draft.js";
import type { SnapshotUpdates, WorkspaceRequests } from "./use-workspace-requests.js";
import type { ChatExportFormat, ChatModerationResolution } from "./workspace-types.js";

interface TableChatOptions extends SnapshotUpdates {
  campaignId: string;
  currentUserId: string;
  deviceSeat?: CampaignMemberInfo;
  messages: ChatMessage[];
  tableSources?: TableSources;
  actors?: Snapshot["actors"];
  members?: Snapshot["members"];
  diceFormula: string;
  diceVisibility: DiceRoll["visibility"];
  demo?: { sceneId?: string; nextId(prefix: string): string };
  requests: Pick<WorkspaceRequests, "workspaceRequestIsCurrent" | "runWorkspaceBoundAction" | "beginAppendMutation" | "completeAppendMutation">;
  outbox: Pick<TableOutbox, "post">;
  macroDesk: { command(query: string): void; controls?: Pick<MacroControls, "create" | "reviewFormula"> };
  refreshTable(syncStatus?: boolean): Promise<unknown>;
  invalidateInFlightRefreshes(): void;
  setStatus(message: string): void;
  setRollStatusAfterDiceReveal(roll: DiceRoll, result: string): void;
}

type MessageChange = { kind: "edit"; body: string } | { kind: "delete" } | { kind: "moderate"; moderationStatus: ChatModerationResolution };
type Origin = "table" | "chat-command";

// Both transports acknowledge the write. Only the live projection tells us
// which rows we may render. A roll also needs its matching chat entry.
function receivedPost(snapshot: Snapshot, post: ChatMessage | DiceRoll) {
  const isRoll = "total" in post;
  const rollId = isRoll ? post.id : post.rollId;
  return snapshot.chat.some(message => message.campaignId === post.campaignId && message.userId === post.userId
    && (isRoll ? message.rollId === post.id : message.id === post.id && message.updatedAt >= post.updatedAt))
    && (!rollId || snapshot.rolls.some(roll => roll.id === rollId && roll.campaignId === post.campaignId && roll.userId === post.userId));
}

export function useTableChat(options: TableChatOptions) {
  const { campaignId, currentUserId, messages, snapshotRef, setSnapshot, demo, diceFormula, diceVisibility,
    macroDesk, outbox, refreshTable, setStatus, setRollStatusAfterDiceReveal } = options;
  const { workspaceRequestIsCurrent, runWorkspaceBoundAction, beginAppendMutation, completeAppendMutation } = options.requests;
  const empty: ChatDraft = { campaignId, currentUserId, command: "", replyId: "" };
  const seat = !demo && options.deviceSeat?.campaignId === campaignId && options.deviceSeat.userId === currentUserId
    ? options.deviceSeat : undefined;
  const { savedDiceFormulas, recentDiceCount, rememberFormula } = useDiceFormulas(seat, Boolean(demo));
  const draftKey = tableDraftKey("chat", seat);
  const [draft, setDraft, device] = useDeviceDraft<ChatDraft>(draftKey, empty,
    (value): value is ChatDraft => validChatDraft(value, campaignId, currentUserId), plainDraft);
  // Only an explicit handoff gets focus. The request follows this exact in-memory
  // draft until lazy chat mounts, never a later edit, restored copy or other seat.
  const [draftFocus] = useState(() => new WeakMap<ChatDraft, (input: HTMLTextAreaElement) => void>());
  const sameSeat = (value: typeof draft) => value.campaignId === campaignId && value.currentUserId === currentUserId;
  const { command, replyId, speakAs, whisperTo } = sameSeat(draft) ? draft : empty;
  const speakerOptions = useMemo(() => chatSpeakers(seat, options.actors), [seat, options.actors]);
  const { journals, items, rollableTables } = options.tableSources ?? {};
  const tableLinks = useMemo(() => journals && items ? tableLinkIndex(seat, options.actors, { journals, items, rollableTables }) : undefined,
    [seat, options.actors, journals, items, rollableTables]);
  const replyTarget = replyId ? messages.find((message) => message.id === replyId && message.campaignId === campaignId) : undefined;
  const hasInline = command.includes("[[") && command.includes("]]");
  const privateReply = replyId && replyTarget?.visibility !== "public";
  const draftCommand = hasInline || command.trimStart().startsWith("/") || privateReply || whisperTo
    ? parseChatCommand(command) : undefined;
  const speaker = reviewSpeaker(speakAs, speakerOptions, draftCommand, !draftCommand && command.trimStart().startsWith("/"));
  const privateCommand = whisperTo || (draftCommand?.kind === "chat" && draftCommand.visibility !== "public");
  const previewAudience = privateReply && !replyTarget
    ? { error: "The original message is unavailable. Clear the reply to choose a new audience." }
    : privateReply || privateCommand || hasInline
      ? chatAudience(draftCommand, options.members ?? snapshotRef.current.members, campaignId, currentUserId, replyTarget, whisperTo)
      : undefined;
  const replyAudience = privateReply ? previewAudience : undefined;
  const commandAudience = privateCommand && !privateReply ? previewAudience : undefined;
  const inlinePreview = hasInline && previewAudience && draftCommand?.kind === "chat" && draftCommand.body.includes("[[")
    ? inlineRollPreview(draftCommand.body, previewAudience) : undefined;

  function updateComposer(patch: Partial<Pick<ChatDraft, "command" | "replyId" | "speakAs" | "whisperTo">>) {
    setDraft((value) => {
      const current = sameSeat(value) ? value : empty;
      const next = { ...current, ...patch };
      // Keep a private draft in memory even during deletion of its command prefix.
      const memoryOnly = Boolean(next.speakAs || next.replyId || next.whisperTo || (next.command && (current.memoryOnly || /^\s*\//m.test(next.command))));
      return { ...next, memoryOnly };
    });
  }

  function chooseWhisper(ids?: readonly string[]) {
    assertCurrent();
    if (!draftKey || !seat?.active) return;
    // Ending a whisper also discards any unsent text. It must never migrate to public chat.
    if (!ids) {
      if (whisperTo) setDraft(empty);
      return;
    }
    updateComposer({ whisperTo: [...new Set(ids)] });
  }

  function assertCurrent() {
    if (!workspaceRequestIsCurrent(campaignId, currentUserId)) throw new Error("The campaign or account changed. Reopen chat.");
  }

  function requireCampaign() {
    assertCurrent();
    if (demo) throw new Error("Open a campaign to use this tool.");
  }

  // Treat the text and reply as a unit. A delayed send must never strip
  // the private audience from text typed while it was in flight.
  function clearSubmitted() {
    if (!workspaceRequestIsCurrent(campaignId, currentUserId)) return;
    setDraft((value) => {
      if (!sameSeat(value) || value.speakAs !== speakAs || value.whisperTo !== whisperTo) return value;
      if (value.command === command && value.replyId === replyId) return whisperTo ? { ...empty, whisperTo, memoryOnly: true } : empty;
      // Text typed during a delayed send keeps its audience, but a character
      // selection is good for one post only.
      return speakAs ? { ...value, speakAs: undefined } : value;
    });
  }

  function macros() {
    if (!macroDesk.controls) throw new Error("Macros are unavailable for this seat.");
    return macroDesk.controls;
  }

  async function saveCurrentDiceFormula() {
    assertCurrent();
    const formula = diceFormula.trim();
    if (!formula) return;
    if (!demo) return macros().create();
    if (!rememberFormula(formula)) return setStatus("Use a numeric dice formula up to 512 characters.");
    setStatus(`Saved ${formula} for this demo tab`);
  }

  async function reconcilePost(result: ChatMessage | DiceRoll, controller: AbortController, syncStatus: boolean) {
    // HTTP can finish before React commits the matching socket event. Give
    // the event a short grace period, then reconcile missing or partial data.
    if (seat && result.campaignId === campaignId && result.userId === currentUserId) {
      if (!receivedPost(snapshotRef.current, result)) await new Promise(resolve => setTimeout(resolve, 150));
      if (controller.signal.aborted || !workspaceRequestIsCurrent(campaignId, currentUserId)) return;
      if (receivedPost(snapshotRef.current, result)) {
        if (syncStatus) setStatus("Synced");
        return;
      }
    }
    await refreshTable(syncStatus);
  }

  async function send(origin: Origin, action: OutboundAction, demoLabel = "Table roll") {
    assertCurrent();
    const fromChat = origin === "chat-command";
    if (demo) {
      const { message, roll } = blankCanvasPost(demo, currentUserId, action, demoLabel, fromChat ? replyTarget?.id : undefined);
      setSnapshot((current) => ({ ...current, chat: [...current.chat, message], rolls: roll ? [...current.rolls, roll] : current.rolls }));
      if (fromChat) clearSubmitted();
      if (roll) setRollStatusAfterDiceReveal(roll, `Rolled ${roll.total} for this demo tab`);
      else setStatus("Message added for this demo tab");
      return;
    }
    if (action.kind === "roll") {
      const { formula, visibility } = action.data;
      if (formula.includes("@") || /^\/gmroll\s/i.test(formula.trim())) {
        return macros().reviewFormula(formula, visibility, fromChat ? clearSubmitted : undefined);
      }
    }

    const scope = action.kind === "chat" ? "chat:create" : `dice-roll:${origin}`;
    await runWorkspaceBoundAction(async ({ controller }) => {
      const attempt = beginAppendMutation(scope, { userId: currentUserId, data: action.data });
      const savedText = fromChat && action.kind === "chat" && (device.status === "saved" || device.status === "restored");
      const result = await outbox.post(action, {
        idempotencyKey: attempt.idempotencyKey, signal: controller.signal,
        ...(savedText && { takeDraft() {
          // Keep the text in the open editor. Never put a rejected post
          // back over newer writing in this tab or on this device.
          if (!device.discard(draft)) throw new Error("The device draft changed or could not be cleared. Review the message before retrying.");
          return () => setDraft(current => current === draft ? { ...draft } : current);
        } }),
      });
      completeAppendMutation(scope, attempt);
      return result;
    }, async (result, { controller }) => {
      if (fromChat) clearSubmitted();
      if (!result) return setStatus(action.kind === "chat" ? "Message queued for reconnection" : "Roll queued for reconnection");
      if ("total" in result) {
        if (action.kind === "roll" && !action.data.macro && action.data.visibility === "public" && result.visibility === "public"
          && result.campaignId === campaignId && result.userId === currentUserId && result.formula === action.data.formula) {
          rememberFormula(result.formula);
        }
        setRollStatusAfterDiceReveal(result, `Rolled ${result.total}`);
      }
      await reconcilePost(result, controller, action.kind === "chat");
    });
  }

  function rollDice(formulaOverride?: string, demoLabel?: string) {
    const formula = typeof formulaOverride === "string" && formulaOverride.trim() ? formulaOverride.trim() : diceFormula;
    return send("table", { kind: "roll", data: { campaignId, formula, visibility: diceVisibility, label: "Table roll" } }, demoLabel);
  }

  async function submitChatCommand(mode?: "inline") {
    assertCurrent();
    if (speaker?.error) return setStatus(speaker.error);
    if (previewAudience && "error" in previewAudience) return setStatus(previewAudience.error);
    const inline = mode === "inline" ? inlinePreview : undefined;
    if (mode === "inline" && !inline) return setStatus("Add one inline roll to a chat message.");
    if (inline && "error" in inline) return setStatus(inline.error);
    const parsed = draftCommand ?? parseChatCommand(command);
    if (!parsed) return;
    if (parsed.kind === "error") return setStatus(parsed.message);
    if (parsed.kind === "macro") {
      macroDesk.command(parsed.query);
      updateComposer({ command: "" });
      return;
    }
    if (parsed.kind === "roll") {
      return send("chat-command", { kind: "roll", data: { campaignId, formula: parsed.formula, visibility: parsed.visibility, label: "Table roll" } });
    }
    const problem = chatBodyError(parsed.body);
    if (problem) return setStatus(problem);
    const audience = whisperTo
      ? chatAudience(parsed, snapshotRef.current.members, campaignId, currentUserId, replyTarget, whisperTo)
      : previewAudience ?? chatAudience(parsed, snapshotRef.current.members, campaignId, currentUserId);
    if ("error" in audience) return setStatus(audience.error);
    const type = parsed.messageType === "plain" && audience.visibility === "whisper" ? "whisper" : parsed.messageType;
    return send("chat-command", { kind: "chat", data: {
      campaignId, body: parsed.body, type, ...audience, ...(speakAs && { speakAs }), ...(inline && { inlineRoll: true as const }), replyToMessageId: replyTarget?.id
    } });
  }

  async function changeMessage(message: ChatMessage, change: MessageChange) {
    assertCurrent();
    if (message.campaignId !== campaignId) throw new Error("This message belongs to another campaign.");
    if (change.kind === "edit" && message.userId !== currentUserId) throw new Error("You can only edit your own messages.");
    if (change.kind === "edit" && message.inlineRollAt !== undefined) throw new Error("Inline roll results cannot be edited.");
    if (change.kind === "edit" && message.macroInvite) throw new Error("Macro invitations cannot be edited.");
    if (change.kind === "edit" && message.speakerName) throw new Error("Messages sent as a character cannot be edited.");
    const live = snapshotRef.current.chat.find((item) => item.id === message.id);
    if (change.kind === "edit" && (!live || !sameEditRevision(live, message))) {
      throw new Error("This message changed. Review the latest text before saving.");
    }
    const marked = change.kind === "moderate" ? "marked " + titleCaseLabel(change.moderationStatus) : undefined;
    if (demo) {
      const updatedAt = new Date().toISOString();
      const patch = change.kind === "edit" ? { body: change.body, editedAt: updatedAt, editedByUserId: currentUserId }
        : change.kind === "moderate" ? { moderationStatus: change.moderationStatus, moderatedAt: updatedAt, moderatedByUserId: currentUserId }
        : undefined;
      setSnapshot((current) => ({
        ...current,
        chat: patch ? current.chat.map((item) => item.id === message.id ? { ...item, ...patch, updatedAt } : item)
          : current.chat.filter((item) => item.id !== message.id)
      }));
      setStatus("Demo message " + (marked ?? (change.kind === "delete" ? "deleted locally" : "edited locally")));
      return change.kind === "edit" ? { ...message, ...patch, updatedAt } : undefined;
    }
    // Edits always use the revision reviewed in the editor, even if chat refreshes.
    const latest = change.kind === "edit" ? message : live ?? message;
    let saved: ChatMessage | undefined;
    const path = "/api/v1/chat/messages/" + encodeURIComponent(message.id);
    const scope = `chat:${change.kind}:${message.id}`;
    await runWorkspaceBoundAction(({ controller }) => {
      const signal = controller.signal;
      if (change.kind === "delete") return apiDelete<ChatMessage>(path + "?expectedUpdatedAt=" + encodeURIComponent(latest.updatedAt), {
        signal, idempotencyKey: sharedMutationIdempotencyKey(scope, latest.updatedAt, {})
      });
      const fields = change.kind === "edit" ? { body: change.body } : { moderationStatus: change.moderationStatus };
      const payload = { ...fields, expectedUpdatedAt: latest.updatedAt };
      return apiPatch<ChatMessage>(change.kind === "edit" ? path : path + "/moderation", payload, {
        signal, idempotencyKey: sharedMutationIdempotencyKey(scope, latest.updatedAt, payload)
      });
    }, async (updated) => {
      if (change.kind === "edit") {
        if (!updated || !sameEditTarget(updated, message) || updated.body !== change.body
          || !(Date.parse(updated.updatedAt) > Date.parse(message.updatedAt))) return;
        const current = snapshotRef.current.chat.find((item) => item.id === message.id);
        if (!current || (!sameEditRevision(current, message) && !sameEditRevision(current, updated))) {
          throw new Error("The message changed again. Review the latest text before saving.");
        }
        saved = updated;
        setSnapshot((current) => ({ ...current, chat: current.chat.map((item) =>
          item.id === updated.id && item.updatedAt <= updated.updatedAt ? updated : item) }));
        return setStatus("Message edited");
      }
      setStatus("Chat message " + (marked ?? "deleted"));
      await refreshTable(change.kind === "delete");
    });
    if (change.kind === "edit" && !saved) throw new Error("Couldn't confirm this edit. Check the saved message before retrying.");
    return saved;
  }

  async function exportChatHistory(format: ChatExportFormat) {
    requireCampaign();
    await runWorkspaceBoundAction(
      (request) => apiChatExport(request.campaignId, format, request.controller.signal),
      (blob, request) => {
        downloadBlob(`chat-${request.campaignId}-${new Date().toISOString().slice(0, 10)}.${format}`, blob);
        setStatus(`Exported chat history as ${format.toUpperCase()}`);
      }
    );
  }

  function apply(update: (current: Snapshot) => Snapshot) {
    options.invalidateInFlightRefreshes();
    setSnapshot(update);
  }

  function checkCreation(kind: "deck" | "table", creation?: CollectionCreation) {
    if (!creation) return;
    const current = activeTableSeat(snapshotRef.current, campaignId, currentUserId, getSessionTransportEpoch());
    if (!current || !creation.draftKey || tableDraftKey(kind, current) !== creation.draftKey) {
      throw new Error("Your campaign seat changed. Reopen the collection to review your draft.");
    }
  }

  const rail = {
    command, replyTarget, replyAudience, commandAudience, inlinePreview, savedDiceFormulas, recentDiceCount, tableLinks,
    onDraftReady: draftFocus.get(draft),
    speakerOptions, speaker, onSpeakAs: (actor) => updateComposer({ speakAs: actor }),
    whisperTo, onWhisperTo: draftKey && seat?.active ? chooseWhisper : undefined,
    chatDraftStatus: device.status, tableControlsKey: tableControlsKey(seat),
    deckDraftKey: tableDraftKey("deck", seat), tableDraftKey: tableDraftKey("table", seat),
    setCommand: (text) => updateComposer({ command: text }),
    onReplyToMessage: (message) => {
      if (command.trim() && replyAudience && message.id !== replyId) return setStatus("Finish or clear your private reply first.");
      updateComposer({ replyId: message.id });
    },
    onClearReply: () => updateComposer({ replyId: "" }),
    onRollDice: rollDice, onSaveDiceFormula: saveCurrentDiceFormula, onSubmitCommand: submitChatCommand,
    onEditMessage: (message, body) => changeMessage(message, { kind: "edit", body }),
    onDeleteMessage: async (message) => { await changeMessage(message, { kind: "delete" }); },
    onModerateMessage: async (message, moderationStatus) => { await changeMessage(message, { kind: "moderate", moderationStatus }); },
    async onCardDeckMutation(mutation, onApplied?: (deckId: string) => void) {
      requireCampaign();
      const creation = mutation.kind === "create" ? mutation.creation : undefined;
      checkCreation("deck", creation);
      await runWorkspaceBoundAction(
        (request) => submitCardDeckMutation(request, mutation, beginAppendMutation, completeAppendMutation),
        ({ update, deckId }) => { checkCreation("deck", creation); apply(update); onApplied?.(deckId); }
      );
    },
    async onTableMutation(mutation, onApplied?: (createdId?: string) => void) {
      requireCampaign();
      const creation = mutation.kind === "create" ? mutation.creation : undefined;
      checkCreation("table", creation);
      await runWorkspaceBoundAction(
        (request) => submitTableMutation(request, mutation, beginAppendMutation, completeAppendMutation),
        async (result, { controller }) => {
          if ("draw" in result) {
            const current = activeTableSeat(snapshotRef.current, campaignId, currentUserId);
            if (!current?.permissions.includes("chat.read") ||
                (result.draw.visibility === "gm_only" && !current.permissions.includes("campaign.update"))) return;
            const stillHere = () => !controller.signal.aborted && workspaceRequestIsCurrent(campaignId, currentUserId);
            try {
              // A replay may match a stale local row if we missed a deletion while disconnected.
              if (result.replayed) await refreshTable(true);
              else await reconcilePost(result.draw, controller, true);
            } catch {
              if (stillHere()) setStatus("Draw confirmed. Refresh the page to check chat before drawing again.");
            }
            if (stillHere()) onApplied?.();
            return;
          }
          checkCreation("table", creation);
          apply(result.update);
          onApplied?.(result.createdId);
        }
      );
    }
  } satisfies Partial<ChatRailProps>;

  function beginChatDraft(mode: "gm" | "emote", body = "") {
    requireCampaign();
    if (command || replyId || speakAs || whisperTo) {
      setStatus("Finish your current message or reply before starting a new draft.");
      return false;
    }
    const prefix = mode === "gm" ? "/gm " + body : "/me ";
    const next = { ...empty, command: prefix, memoryOnly: true };
    const launcher = document.activeElement;
    draftFocus.set(next, (box) => {
      if (!draftFocus.delete(next) || !workspaceRequestIsCurrent(campaignId, currentUserId)) return;
      if (box.value !== prefix || box.closest("[inert], [hidden]")) return;
      if (document.activeElement !== launcher && document.activeElement !== document.body) return;
      box.focus();
      box.setSelectionRange(prefix.length, prefix.length);
    });
    setDraft((value) => sameSeat(value) && (value.command || value.replyId || value.speakAs || value.whisperTo) ? value : next);
    return true;
  }

  return { rail, rollDice, exportChatHistory, beginChatDraft, resetComposer: () => setDraft(empty) };
}
