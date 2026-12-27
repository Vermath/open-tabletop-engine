import { composingKey } from "./player-text.js";
import { shortLandscape, useMedia } from "./use-media.js";
import { interfaceMotionReduced } from "./interface-presence.js";
import { DiceFairnessLauncher } from "./dice-fairness-launcher.js";
import { DiceOddsLauncher } from "./dice-odds-launcher.js";
import { publicDamageRoll } from "./damage-prefill.js";
import { TableOutboxStatus } from "./table-outbox-status.js";
import type { TableOutbox } from "./table-outbox.js";
import type { DeviceDraftStatus } from "./use-device-draft.js";
import { useDevicePreference } from "./device-preference.js";
import { EmptyState } from "./workspace-states.js";
import type { CardDeck, ChatMessage, ChatSpeaker, DiceRoll, RollableTable } from "@open-tabletop/core";
import { Check, ChevronDown, Dices, Drama, LockKeyhole, MessageSquare, MoreHorizontal, PencilLine, Plus, Reply, Save, Send, ShieldCheck, Sigma, Trash2, X } from "lucide-react";
import { lazy, memo, Suspense, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { TableSkipLink } from "./table-skip-link.js";
import { verifyDiceRoll, type DiceRollVerification, type Snapshot } from "./api.js";
import { ActionMenu } from "./action-menu.js";
import { memoWithEventProps } from "./memo-with-event-props.js";
import type { ChatDestination } from "./use-chat-navigation.js";
import { campaignSearchAnchorId } from "./campaign-search-navigation.js";
import { addDieToFormula, adjustDiceModifier, diceQuickPresets, diceTraySides, rollHighlight, rollTermHighlight } from "./dice-insights.js";
import { errorMessage, formatDateTime, formatNumber, formatRollTermDetail, formatRollTermName, rollTermTotal, safeProbabilityRange, titleCaseLabel } from "./sheet-format.js";
import { RollableTablesPanel } from "./rollable-tables-panel.js";
import { TableDrawDetails } from "./rollable-draw-details.js";
import type { TableMutation } from "./rollable-table-actions.js";
import type { TableLinks } from "./rollable-table-links.js";
import type { MutateCardDeck } from "./card-deck-actions.js";
import { ChatLogLauncher } from "./chat-log-launcher.js";
import { chatBodyError, chatBodyLimit, chatDraftLimit, parseChatCommand } from "./chat-command.js";
import { useChatMessageEdit, type EditChatMessage } from "./use-chat-message-edit.js";
import { canReceiveWhisper, chatMemberNames, whisperNames, type ChatAudience } from "./chat-recipient.js";
import type { WhisperSettings } from "./chat-whisper-dialog.js";
import { ChatSpeakerPicker, type ChatVoiceProps } from "./chat-speaker.js";
import { inlineRollParts, type InlinePreview } from "./chat-inline-roll.js";
import "./chat-inline-roll.css";
import "./chat-reply.css";
import type { ChatExportFormat } from "./workspace-types.js";
import { CardDeckLauncher } from "./card-deck-launcher.js";
import { invitedMacro, macroKey, privateMacro, repeatableRoll, type MacroControls } from "./dice-macro-state.js";
import { t } from "./i18n.js";

const ChatWhisperDialog = lazy(() => import("./chat-whisper-dialog.js"));

export type ChatRailProps = ChatVoiceProps & {
  destination?: ChatDestination;
  visible?: boolean;
  localDemo?: boolean;
  outbox?: TableOutbox;
  docked?: boolean;
  onPin?(): void;
  onExportHistory?(format: ChatExportFormat): Promise<void>;
  tables?: RollableTable[];
  tableLinks?: TableLinks;
  tableControlsKey?: string;
  tableDraftKey?: string;
  cardDecks?: CardDeck[];
  deckDraftKey?: string;
  onCardDeckMutation?: MutateCardDeck;
  canManageTables?: boolean;
  canAuditDice?: boolean;
  onTableMutation?(action: TableMutation, onApplied?: () => void): Promise<void>;
  campaignId: string;
  command: string;
  onDraftReady?(input: HTMLTextAreaElement): void;
  chatDraftStatus?: DeviceDraftStatus;
  commandAudience?: ChatAudience;
  whisperTo?: readonly string[];
  onWhisperTo?(ids?: readonly string[]): void;
  setCommand(value: string): void;
  replyTarget?: ChatMessage;
  replyAudience?: ChatAudience;
  inlinePreview?: InlinePreview;
  messages: ChatMessage[];
  rolls: DiceRoll[];
  concealedRollIds: ReadonlySet<string>;
  members: Snapshot["members"];
  presences: Snapshot["presences"];
  scenes: Snapshot["scenes"];
  diceFormula: string;
  setDiceFormula(value: string): void;
  diceVisibility: DiceRoll["visibility"];
  setDiceVisibility(value: DiceRoll["visibility"]): void;
  savedDiceFormulas: string[];
  recentDiceCount?: number;
  macroTools?: MacroControls;
  onRollDice(): Promise<void>;
  onDamageRoll?(message: ChatMessage, roll: DiceRoll): void;
  onSaveDiceFormula(): Promise<void>;
  onSubmitCommand(mode?: "inline"): Promise<void>;
  onClearReply(): void;
  currentUserId: string;
  onReplyToMessage(message: ChatMessage): void;
  onEditMessage: EditChatMessage;
  onDeleteMessage(message: ChatMessage): Promise<void>;
  onModerateMessage(message: ChatMessage, status: "open" | "follow_up" | "reviewed"): Promise<void>;
  canModerate: boolean;
  canWrite?: boolean;
  canRollDice: boolean;
  dice3dEnabled: boolean;
  onToggleDice3d(): void;
  notificationPreference: "all" | "mentions" | "none";
  connectionState: "idle" | "connecting" | "connected" | "reconnecting" | "syncing" | "offline";
};

export function diceFormulaRangeLabel(formula: string): string {
  if (formula.includes("@")) return "Roll to review the character values and prompts.";
  if (!formula.trim()) return "Enter a formula to preview its possible total.";
  const range = safeProbabilityRange(formula.trim());
  if (range && /^[^+-]*(?:>=|<=|≥|≤)\s*\d+\s*$/.test(formula)) return `Possible successes: ${formatNumber(range.min)} to ${formatNumber(range.max)}`;
  return range ? `Possible total: ${formatNumber(range.min)} to ${formatNumber(range.max)}` : "Range unavailable: check the notation or use a bounded formula.";
}

export function chatStreamIsNearBottom(input: Pick<HTMLElement, "clientHeight" | "scrollHeight" | "scrollTop">, threshold = 32): boolean {
  return input.scrollHeight - input.scrollTop - input.clientHeight <= threshold;
}

export function ChatRail(props: ChatRailProps) {
  return <CampaignChatRail key={props.campaignId} {...props} />;
}

export const MemoizedChatRail = memoWithEventProps(ChatRail, [
  "onPin", "onExportHistory", "onTableMutation", "onCardDeckMutation", "setCommand", "setDiceFormula", "setDiceVisibility", "onRollDice", "onSaveDiceFormula", "onSubmitCommand",
  "onDamageRoll", "onClearReply", "onReplyToMessage", "onEditMessage", "onDeleteMessage", "onModerateMessage", "onToggleDice3d", "onSpeakAs", "onWhisperTo",
]);

function CampaignChatRail(props: ChatRailProps) {
  const messageInputId = useId();
  const streamRef = useRef<HTMLDivElement>(null);
  const previousMessagesRef = useRef(props.messages);
  const compact = useMedia(shortLandscape);
  const phone = useMedia("(max-width: 640px)");
  const [shortPane, setShortPane] = useState(false);
  // A landscape inspector may be much shorter than the browser. Measuring
  // the entire pane avoids a feedback loop when the tray changes height.
  useEffect(() => {
    const pane = streamRef.current?.parentElement;
    if (props.docked || !pane || typeof ResizeObserver === "undefined") return;
    const measure = () => setShortPane(pane.clientHeight < 490);
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    measure();
    return () => observer.disconnect();
  }, [props.docked]);
  const [tablesOpen, setTablesOpen] = useState(false);
  const canDrawTables = Boolean(props.canRollDice && props.canWrite);
  const tables = props.tables?.filter((table) => table.campaignId === props.campaignId && (props.canManageTables || table.visibility === "public"));
  const tableLinks = props.tableLinks?.campaignId === props.campaignId && props.tableLinks.userId === props.currentUserId
    ? props.tableLinks : undefined;
  // A second full-height tray would leave no space to read the draw. Keep
  // the seat's manual dice preference when they collapse the table tools.
  const tablesExpanded = Boolean(tablesOpen && tables && props.onTableMutation && (props.canManageTables || (canDrawTables && tables.length)));
  const shortRail = compact || shortPane;
  const replying = Boolean(props.replyTarget || props.replyAudience);
  const controls = props.tableControlsKey;
  const trayKey = !props.docked && controls ? controls + ":tray:" + (shortRail ? "short" : phone ? "phone" : "wide") : undefined;
  const [diceHidden, setDiceHidden, trayReset] = useDevicePreference<boolean | undefined>(trayKey, undefined,
    (value): value is boolean => typeof value === "boolean");
  const [pickerUserId, setPickerUserId] = useState<string>();
  const pickingSpeaker = pickerUserId === props.currentUserId && Boolean(props.canWrite && props.speakerOptions?.length);
  const composing = phone && (replying || Boolean(props.inlinePreview) || pickingSpeaker || Boolean(props.speaker) || Boolean(props.whisperTo));
  const [revealDice, setRevealDice] = useState(false);
  // Opening odds or making room for a phone reply never rewrites a layout preference.
  useEffect(() => setRevealDice(false), [composing, trayKey, trayReset]);
  const readingRolls = props.localDemo && shortRail;
  const trayHidden = tablesExpanded || (!revealDice && (composing || readingRolls || (diceHidden ?? shortRail)));
  const [diceActionStatus, setDiceActionStatus] = useState("");
  const [followingLatest, setFollowingLatest] = useState(true);
  const [unseenMessageCount, setUnseenMessageCount] = useState(0);
  const memberNames = useMemo(() => chatMemberNames(props.members, props.campaignId), [props.members, props.campaignId]);
  const whisper = props.canWrite && !props.localDemo && props.onWhisperTo &&
    (props.whisperTo || props.members.some((member) => canReceiveWhisper(member, props.campaignId, props.currentUserId)))
    ? { campaignId: props.campaignId, members: props.members, selected: props.whisperTo, choose: props.onWhisperTo } : undefined;
  const visibleMessage = (message: ChatMessage) => !message.rollId || !props.concealedRollIds.has(message.rollId);
  const messageById = new Map(props.messages.filter(visibleMessage).map((message) => [message.id, message]));
  const rollById = useMemo(() => new Map(props.rolls.map((roll) => [roll.id, roll])), [props.rolls]);
  const sceneNames = new Map(props.scenes.map((scene) => [scene.id, scene.name]));
  const macros = props.canRollDice ? props.macroTools : undefined;

  // Keep the new tail in the first painted frame, including when the oldest row
  // drops out of a full window. Readers in history keep control of their scroll.
  useLayoutEffect(() => {
    const stream = streamRef.current;
    const previousMessages = previousMessagesRef.current;
    const previousTail = previousMessages.at(-1);
    const currentTail = props.messages.at(-1);
    // Older history and tail deletion must not move the known latest point back.
    if (!previousTail || (currentTail && currentTail.createdAt >= previousTail.createdAt)) previousMessagesRef.current = props.messages;
    if (!stream) return;
    if (followingLatest) {
      // A closed inspector keeps its mounted stream but has no scroll box.
      if (props.visible !== false) stream.scrollTo({ top: stream.scrollHeight });
      return;
    }
    if (previousMessages === props.messages) return;
    const previousIds = new Set(previousMessages.map((message) => message.id));
    const previousTailIndex = previousTail ? props.messages.findIndex((message) => message.id === previousTail.id) : -1;
    const added = props.messages.filter((message, index) => !previousIds.has(message.id)
      && (!previousTail || (previousTailIndex >= 0 ? index > previousTailIndex : message.createdAt > previousTail.createdAt))).length;
    if (added > 0) setUnseenMessageCount((count) => count + added);
  }, [followingLatest, props.visible, props.messages, trayHidden, tablesExpanded, props.concealedRollIds.size, replying, Boolean(props.inlinePreview)]);

  // Resolve after the initial jump to the tail and after the launching dialog
  // releases focus. A later navigation or seat switch cancels the handoff.
  useLayoutEffect(() => {
    const destination = props.destination;
    if (!destination) return;
    if (destination.kind === "latestRoll") {
      // A deliberate “See rolls” should work again after browsing older rolls
      // or opening the tray. Keep the composer and saved dice preference intact.
      setRevealDice(false);
      setFollowingLatest(true);
      setUnseenMessageCount(0);
    }
    const frame = requestAnimationFrame(() => {
      const stream = streamRef.current;
      if (!stream || stream.closest("[inert], [hidden]")) return;
      const row = destination.kind === "latestRoll"
        ? Array.from(stream.querySelectorAll<HTMLElement>(".chat-roll-summary")).at(-1)
        : stream.querySelector<HTMLElement>("#" + CSS.escape(destination.id));
      if (row) {
        row.focus({ preventScroll: true });
        row.scrollIntoView({ block: destination.kind === "latestRoll" ? "nearest" : "center" });
        setFollowingLatest(chatStreamIsNearBottom(stream));
      }
      destination.done(Boolean(row));
    });
    return () => cancelAnimationFrame(frame);
  }, [props.destination]);

  const jumpToLatest = () => {
    const stream = streamRef.current;
    if (stream) stream.scrollTo({ top: stream.scrollHeight, behavior: interfaceMotionReduced() ? "instant" : "smooth" });
    setFollowingLatest(true);
    setUnseenMessageCount(0);
  };

  const runDiceAction = async (pending: string, action: () => Promise<void>) => {
    setDiceActionStatus(pending);
    try {
      await action();
      setDiceActionStatus("");
    } catch (error) {
      setDiceActionStatus(t("{0} failed: {1}", pending.replace(/\.{3}$/, ""), errorMessage(error)));
    }
  };

  return (
    <section className="chat-rail" aria-label={t("Chat")} data-compact={props.docked || trayHidden || undefined}
      data-short-rail={shortRail || props.docked || undefined}>
      {props.canWrite !== false && <TableSkipLink targetId={messageInputId}>{t("Skip to chat message")}</TableSkipLink>}
      <div className="chat-presence-summary" aria-label={t("Campaign chat status")}>
        {props.localDemo ? <span>{t("Local demo")}</span> : <>
          <span><span className={`presence-dot presence-${props.connectionState}`} aria-hidden="true" /> {props.connectionState === "connected" ? t("Connected") : props.connectionState === "syncing" ? t("Syncing table") : props.connectionState === "reconnecting" || props.connectionState === "connecting" ? t("Reconnecting table") : t("Table offline")}</span>
          {props.outbox && <TableOutboxStatus outbox={props.outbox} memberNames={memberNames} />}
          <details className="chat-presence-disclosure" onKeyDown={(event) => {
            if (event.key !== "Escape" || !event.currentTarget.open) return;
            event.stopPropagation();
            event.currentTarget.open = false;
            event.currentTarget.querySelector("summary")?.focus();
          }}>
            <summary>{t("{0} online", formatNumber(props.presences.length))} <ChevronDown size={13} aria-hidden="true" /></summary>
            <div className="chat-presence-popup">
              <span>{props.notificationPreference === "all" ? t("All message alerts") : props.notificationPreference === "mentions" ? t("Mention & whisper alerts") : t("Alerts muted")}</span>
              {props.presences.length === 0 ? <span>{t("No participants are connected.")}</span> : (
                <ul className="chat-presence-list" aria-label={t("Online campaign participants")}>
                  {props.presences.map((presence) => (
                    <li key={presence.userId}>
                      <strong>{presence.displayName}</strong>
                      <span>{presence.activeSceneIds.map((id) => sceneNames.get(id) ?? "Visible scene").join(", ") || t("Campaign lobby")}{presence.connectionCount > 1 ? t(" · {0} connections", presence.connectionCount) : ""}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>
        </>}
        <div className="chat-layout-controls">
          {macros && props.docked && <button type="button" className="ghost-button small" aria-haspopup="dialog"
            onClick={macros.open}><Dices size={14} aria-hidden="true" /> {t("Macros")}</button>}
          {!props.docked && <button className="ghost-button small" type="button" aria-expanded={!trayHidden} onClick={() => {
            setTablesOpen(false);
            setRevealDice(trayHidden && Boolean(composing || readingRolls));
            if (!composing && !readingRolls) setDiceHidden(!trayHidden);
          }}>
            <Dices size={14} aria-hidden="true" />{trayHidden ? t("Show dice") : t("Hide dice")}
          </button>}
          {props.onPin && <button className="ghost-button small chat-pin" type="button" title={props.docked ? t("Return to full chat and dice") : t("Keep chat below your other panels")} onClick={props.onPin}>
            {props.docked ? t("Unpin chat") : t("Pin chat")}
          </button>}
        </div>
        {!props.docked && <div className="chat-collections">
          {macros && <button type="button" className="card-deck-launcher" aria-haspopup="dialog" onClick={macros.open}>
            <Dices size={15} aria-hidden="true" /> {t("Macros")}
          </button>}
          {props.onExportHistory && <ChatLogLauncher key={props.tableControlsKey ?? props.currentUserId} campaignId={props.campaignId}
            currentUserId={props.currentUserId} canModerate={props.canModerate}
            messages={props.messages} memberNames={memberNames} concealedRollIds={props.concealedRollIds} onExport={props.onExportHistory}
            onJump={(messageId) => {
              const id = campaignSearchAnchorId("chat", messageId);
              const article = streamRef.current?.querySelector<HTMLElement>("#" + CSS.escape(id));
              article?.focus({ preventScroll: true });
              article?.scrollIntoView({ block: "center" });
            }} />}
          {tables && props.onTableMutation && <RollableTablesPanel key={JSON.stringify([props.campaignId, props.currentUserId, Boolean(props.canManageTables), controls])}
            links={tableLinks}
            expanded={tablesExpanded} onExpand={setTablesOpen} tables={tables} draftKey={props.tableDraftKey} choiceKey={controls && controls + ":table"}
            canManage={Boolean(props.canManageTables)} canDraw={canDrawTables} mutate={props.onTableMutation} />}
          {props.cardDecks && props.onCardDeckMutation && <CardDeckLauncher key={JSON.stringify([props.campaignId, props.currentUserId, Boolean(props.canManageTables), props.canRollDice, props.canWrite, controls])}
            decks={props.cardDecks.filter((deck) => deck.campaignId === props.campaignId && deck.viewerUserId === props.currentUserId && (props.canManageTables || deck.visibility === "public"))}
            draftKey={props.deckDraftKey} choiceKey={controls && controls + ":deck"} members={props.members}
            canManage={Boolean(props.canManageTables)} canPlay={Boolean(props.canRollDice && props.canWrite)} mutate={props.onCardDeckMutation} />}
        </div>}
      </div>
      <form
        className="dice-box chat-dice-box"
        aria-label={t("Dice roller")}
        onSubmit={(event) => {
          event.preventDefault();
          void runDiceAction("Rolling...", props.onRollDice);
        }}
      >
        <Sigma size={16} aria-hidden="true" />
        <input className="dice-formula" aria-label={t("Dice formula")} value={props.diceFormula} placeholder="1d20+5" onChange={(event) => props.setDiceFormula(event.target.value)} />
        <button className="icon-button dice-roll" type="submit" title={t("Roll dice")} aria-label={t("Roll dice")} disabled={!props.canRollDice || !props.diceFormula.trim()}>
          <Dices size={17} aria-hidden="true" />
        </button>
        <select className="dice-visibility" aria-label={t("Dice roll visibility")} value={props.diceVisibility} onChange={(event) => props.setDiceVisibility(event.target.value as DiceRoll["visibility"])}>
          <option value="public">{t("Public")}</option>
          <option value="gm_only">{t("GM only")}</option>
        </select>
        <button className="icon-button dice-save" type="button" title={t("Save dice formula")} aria-label={t("Save dice formula")} disabled={!props.diceFormula.trim()} onClick={() => void runDiceAction("Saving formula...", props.onSaveDiceFormula)}>
          <Plus size={15} />
        </button>
        <select className="dice-saved" aria-label={t("Saved dice formula")} value="" onChange={(event) => {
          const value = event.target.value;
          const entry = macros?.entries.find((item) => macroKey(item) === value);
          if (entry) macros?.review(entry);
          else if (props.savedDiceFormulas.includes(value)) props.setDiceFormula(value);
        }}>
          <option value="">{t("Saved formulas")}</option>
          {!!macros?.entries.length && <optgroup label={t("Review macro")}>
            {macros.entries.map((item) => <option key={macroKey(item)} value={macroKey(item)}>
              {item.name}{item.scope === "device" && t(" · Personal")}{privateMacro(item) && t(" · GM only")}
            </option>)}
          </optgroup>}
          {!!props.recentDiceCount && <optgroup label={props.localDemo ? t("This demo tab") : t("Recent public rolls on this device")}>
            {props.savedDiceFormulas.slice(0, props.recentDiceCount).map((formula) => <option key={formula} value={formula}>{formula}</option>)}
          </optgroup>}
          <optgroup label={t("Quick formulas")}>
            {props.savedDiceFormulas.slice(props.recentDiceCount ?? 0).map((formula) => <option key={formula} value={formula}>{formula}</option>)}
          </optgroup>
        </select>
        <div className="dice-tray" role="group" aria-label={t("Quick dice")}>
          {diceTraySides.map((sides) => (
            <button className="dice-chip" key={sides} type="button" title={t("Add 1d{0} to the formula", sides)} aria-label={t("Add 1d{0} to the formula", sides)} onClick={() => props.setDiceFormula(addDieToFormula(props.diceFormula, sides))}>
              d{sides}
            </button>
          ))}
          {diceQuickPresets.map((preset) => (
            <button className="dice-chip dice-preset-chip" key={preset.id} type="button" title={preset.title} aria-label={preset.title} onClick={() => props.setDiceFormula(preset.formula)}>
              {preset.label}
            </button>
          ))}
          <button className="dice-chip dice-modifier-chip" type="button" title={t("Reduce the roll modifier by 1")} aria-label={t("Reduce dice modifier by 1")} onClick={() => props.setDiceFormula(adjustDiceModifier(props.diceFormula, -1))}>−1</button>
          <button className="dice-chip dice-modifier-chip" type="button" title={t("Increase the roll modifier by 1")} aria-label={t("Increase dice modifier by 1")} onClick={() => props.setDiceFormula(adjustDiceModifier(props.diceFormula, 1))}>+1</button>
          <button className={props.dice3dEnabled ? "dice-chip dice-3d-toggle active" : "dice-chip dice-3d-toggle"} type="button" title={props.dice3dEnabled ? t("3D dice on; click for text-only rolling") : t("Text-only rolling; click to enable 3D dice")} aria-label={props.dice3dEnabled ? t("Use text-only dice") : t("Enable 3D dice")} aria-pressed={props.dice3dEnabled} onClick={props.onToggleDice3d}>
            3D
          </button>
        </div>
        <div className="dice-formula-guidance">
          <p role="status" aria-live="polite">{diceFormulaRangeLabel(props.diceFormula)}</p>
          {!props.docked && <DiceOddsLauncher key={JSON.stringify([props.campaignId, props.currentUserId])}
            formula={props.diceFormula} onApply={props.setDiceFormula} onReveal={() => { setTablesOpen(false); setRevealDice(true); }} />}
          {!props.docked && props.canAuditDice && <DiceFairnessLauncher key={props.campaignId + ":" + props.currentUserId}
            campaignId={props.campaignId} onReveal={() => { setTablesOpen(false); setRevealDice(true); }} />}
          <details>
            <summary>{t("Dice notation")}</summary>
            <p><code>6d10&gt;=8</code> {t("counts kept dice showing 8 or higher.")} <code>3d6&lt;=2</code> {t("counts 2 or lower.")} <code>{t("4dF")}</code> {t("rolls four Fate dice (−1, 0, +1).")}</p>
            <p><code>{t("NdS")}</code> {t("dice,")} <code>d%</code> {t("percentile,")} <code>+/-</code> {t("modifiers,")} <code>{t("kh/kl/dh/dl")}</code> {t("keep or drop,")} <code>{t("rN")}</code> {t("reroll a face,")} <code>!</code> {t("explode, and")} <code>{t("adv/dis")}</code> {t("advantage or disadvantage.")}</p>
          </details>
        </div>
        {diceActionStatus && <p className="chat-action-status chat-dice-status" role="alert">{diceActionStatus}</p>}
      </form>
      <div key={"stream:" + props.currentUserId} className="chat-rail-stream" aria-label={t("Chat messages")} role="region" tabIndex={0} ref={streamRef} onScroll={(event) => {
        if (props.visible === false) return;
        const follows = chatStreamIsNearBottom(event.currentTarget);
        setFollowingLatest(follows);
        if (follows) setUnseenMessageCount(0);
      }}>
        {props.messages.length === 0 ? (
          <EmptyState icon={<MessageSquare size={17} />} text="No messages yet." action={props.canWrite ? { label: "Write a message", run: () => document.getElementById(messageInputId)?.focus() } : undefined} />
        ) : (
          props.messages.map((message) => (
            <ChatMessageItem key={message.id} campaignId={props.campaignId} message={message} memberNames={memberNames}
              tableLinks={message.tableDraws?.length ? tableLinks : undefined}
              replyMessage={message.replyToMessageId ? messageById.get(message.replyToMessageId) : undefined}
              roll={message.rollId ? rollById.get(message.rollId) : undefined}
              rollConcealed={message.rollId ? props.concealedRollIds.has(message.rollId) : false}
              macroTools={message.macroInvite ? macros : undefined} onDamageRoll={props.onDamageRoll}
              currentUserId={props.currentUserId} reviewFormula={message.rollId ? macros?.reviewFormula : undefined}
              canEdit={props.canWrite !== false && message.userId === props.currentUserId && !message.rollableTableId && !message.rollId && message.type !== "roll"}
              canModerate={props.canModerate} onReplyToMessage={props.onReplyToMessage} onEditMessage={props.onEditMessage}
              onDeleteMessage={props.onDeleteMessage} onModerateMessage={props.onModerateMessage} />
          ))
        )}
      </div>
      {unseenMessageCount > 0 && (
        <button className="ghost-button chat-jump-latest" type="button" onClick={jumpToLatest}>
          <ChevronDown size={14} /> {formatNumber(unseenMessageCount)} new {unseenMessageCount === 1 ? t("message") : t("messages")} - jump to latest
        </button>
      )}
      <ChatComposer command={props.command} setCommand={props.setCommand} replyTarget={props.replyTarget && visibleMessage(props.replyTarget) ? props.replyTarget : undefined}
        key={props.tableControlsKey ?? props.currentUserId} inputId={messageInputId} whisper={whisper} onDraftReady={props.onDraftReady}
        speaker={props.speaker} speakerOptions={props.speakerOptions} onSpeakAs={props.canWrite ? props.onSpeakAs : undefined}
        pickingSpeaker={pickingSpeaker} pickSpeaker={(open) => setPickerUserId(open ? props.currentUserId : undefined)}
        chatDraftStatus={props.chatDraftStatus} commandAudience={props.commandAudience}
        inlinePreview={props.canRollDice && props.canWrite !== false ? props.inlinePreview : undefined}
        replyAudience={props.replyAudience} memberNames={memberNames} currentUserId={props.currentUserId}
        onSubmitCommand={props.onSubmitCommand} onClearReply={props.onClearReply} />
    </section>
  );
}


// A new message changes the history index. Pass only the visible reply that
// belongs to each row so appends and typing leave unrelated rows untouched.
export const ChatMessageItem = memo(function ChatMessageItem(props: {
  campaignId: string; message: ChatMessage; roll?: DiceRoll; rollConcealed?: boolean;
  tableLinks?: TableLinks;
  memberNames: Map<string, string>; replyMessage?: ChatMessage; canEdit?: boolean; canModerate?: boolean;
  macroTools?: Pick<MacroControls, "entries" | "reviewInvitation">;
  onDamageRoll?: ChatRailProps["onDamageRoll"]; currentUserId?: string; reviewFormula?: MacroControls["reviewFormula"];
  onReplyToMessage?: ChatRailProps["onReplyToMessage"]; onEditMessage?: ChatRailProps["onEditMessage"];
  onDeleteMessage?: ChatRailProps["onDeleteMessage"]; onModerateMessage?: ChatRailProps["onModerateMessage"];
}) {
  const edit = useChatMessageEdit(props.message, props.canEdit ? props.onEditMessage : undefined);
  const [deleteConfirmation, setDeleteConfirmation] = useState(false);
  const [moderationStatus, setModerationStatus] = useState("");
  const messageKind = props.roll || props.message.rollId || props.message.type === "roll" ? "roll" : props.message.type;
  const author = props.memberNames.get(props.message.userId) ?? props.message.userId;
  const invitation = props.macroTools?.reviewInvitation ? invitedMacro(props.campaignId, props.message, props.macroTools.entries) : undefined;
  const { replyMessage, reviewFormula } = props;
  const repeat = props.roll && props.currentUserId && reviewFormula && props.message.campaignId === props.campaignId
    ? repeatableRoll(props.roll, props.message, props.currentUserId) : undefined;
  const recipientLabel = props.message.visibility === "whisper" ? whisperNames(props.message.recipientUserIds, props.memberNames) : "";

  return (
    <article id={campaignSearchAnchorId("chat", props.message.id)} className={`chat-message chat-message-${messageKind}`}
      data-visibility={props.message.visibility} aria-label={t("{0} message", titleCaseLabel(messageKind))} tabIndex={-1}>
      <header className="chat-message-header">
        <div className="chat-byline">
          <span className={props.message.speakerName ? "chat-author chat-character-message" : "chat-author"} title={author}>
            <bdi>{author}</bdi>
            {props.message.speakerName && <> <span>{t("as")} <bdi>{props.message.speakerName}</bdi></span></>}
            {messageKind === "emote" && <> <bdi>{props.message.body}</bdi></>}
          </span>
          <div className="chat-metadata">
            <span className="chat-time">{formatDateTime(props.message.createdAt)}</span>
            <span className={`chat-visibility chat-visibility-${props.message.visibility}`}>{chatVisibilityLabel(props.message.visibility)}</span>
            {props.message.editedAt && <span className="chat-edited-label" title={t("Edited {0}", formatDateTime(props.message.editedAt))}>{t("edited")}</span>}
            {props.message.moderationStatus && props.message.moderationStatus !== "open" && <span className="chat-visibility"><ShieldCheck size={12} aria-hidden="true" /> {props.message.moderationStatus === "follow_up" ? t("Follow up") : t("Reviewed")}</span>}
          </div>
        </div>
        <span className="chat-message-actions">
          {props.onReplyToMessage && !props.rollConcealed && <button className="chat-message-action" type="button" aria-label={t("Reply to message from {0}", author)} title={t("Reply")} onClick={() => props.onReplyToMessage?.(props.message)}><Reply size={15} /></button>}
          {props.canEdit && !props.message.cardDeckId && !props.message.macroInvite && !props.message.speakerName && !edit.draft && <button className="chat-message-action" type="button" aria-label={t("Edit message from {0}", author)} title={t("Edit message")} onClick={edit.open}><PencilLine size={15} /></button>}
          {!edit.draft && props.canModerate && (props.onDeleteMessage || props.onModerateMessage) && (
            <ActionMenu label={"More actions for message from " + author} className="chat-message-action" onDismiss={() => setDeleteConfirmation(false)} trigger={<MoreHorizontal size={14} aria-hidden="true" />}>
              {(close) => <>
                {props.canModerate && props.onDeleteMessage && <button className="ghost-button small danger" type="button" role="menuitem" onClick={() => {
                  if (!deleteConfirmation) {
                    setDeleteConfirmation(true);
                    setModerationStatus(t("Select delete again to confirm."));
                    return;
                  }
                  close();
                  setDeleteConfirmation(false);
                  setModerationStatus(t("Deleting..."));
                  props.onDeleteMessage?.(props.message).catch((error) => setModerationStatus("Delete failed: " + errorMessage(error)));
                }}><Trash2 size={12} /> {deleteConfirmation ? t("Confirm delete") : t("Delete")}</button>}
                {props.canModerate && props.onModerateMessage && <>
                  <div role="separator" aria-label={"Moderation status for message from " + author} />
                  {(["open", "follow_up", "reviewed"] as const).map((status) => (
                    <button className="ghost-button small" type="button" role="menuitemradio" key={status} aria-checked={(props.message.moderationStatus ?? "open") === status} onClick={() => {
                      close();
                      setModerationStatus(t("Saving moderation..."));
                      props.onModerateMessage?.(props.message, status).then(() => setModerationStatus(t("Moderation saved."))).catch((error) => setModerationStatus("Moderation failed: " + errorMessage(error)));
                    }}>{status === "follow_up" ? t("Follow up") : titleCaseLabel(status)}</button>
                  ))}
                </>}
              </>}
            </ActionMenu>
          )}
        </span>
      </header>
      {replyMessage && (
        <div className="chat-reply-context" aria-label={t("Chat reply context")}>
          <MessageSquare size={13} />
          <span dir="auto">{replyMessage.body.slice(0, 96)}</span>
        </div>
      )}
      {edit.draft ? (
        <form className="chat-edit-form" aria-label={t("Edit chat message")} onSubmit={(event) => {
          event.preventDefault();
          void edit.save();
        }}>
          <textarea dir="auto" aria-label={t("Edited chat message")} value={edit.draft.body} rows={3} onChange={(event) => edit.change(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Escape" && !composingKey(event.nativeEvent)) { event.preventDefault(); edit.cancel(); } }} />
          {edit.stale && <div>
            <p role="status">{edit.canReview ? t("This message changed. Review the latest text before continuing.") : t("The audience changed. Copy your edit before closing.")}</p>
            <p className="chat-body" dir="auto">{props.message.body}</p>
            {edit.canReview && <button className="ghost-button small" type="button" onClick={edit.keep}>{t("Keep my text")}</button>}
          </div>}
          <div className="button-row wrap">
            <button className="ghost-button small" type="submit" disabled={!edit.canSave}><Save size={12} /> {t("Save")}</button>
            <button className="ghost-button small" type="button" disabled={edit.draft.saving} onClick={edit.cancel}><X size={12} /> {t("Cancel")}</button>
            {!props.canEdit ? <span role="status">{t("Editing is no longer allowed. Copy your text before closing.")}</span>
              : !edit.stale && edit.draft.status && <span role="status">{edit.draft.status}</span>}
          </div>
        </form>
      ) : props.roll ? (
        <RollMessageCard campaignId={props.campaignId} onDamageRoll={props.onDamageRoll} message={props.message} roll={props.roll} concealed={props.rollConcealed === true}
          onRepeat={repeat && reviewFormula ? () => reviewFormula(repeat.formula, repeat.visibility) : undefined} />
      ) : props.rollConcealed ? (
        <p className="chat-body">{t("Roll result pending")}</p>
      ) : props.message.rollableTableId ? (
        <div className="rollable-chat-result">
          <small><Dices size={14} aria-hidden="true" /> {t("Table draw")}</small>
          <p className="chat-body" dir="auto">{props.message.body}</p>
          {props.message.campaignId === props.campaignId && !!props.message.tableDraws?.length &&
            <TableDrawDetails message={props.message} links={props.tableLinks} />}
        </div>
      ) : messageKind === "emote" ? null : (
        <p className="chat-body" dir="auto">{props.message.body}</p>
      )}
      {props.message.macroInvite && (invitation
        ? <button type="button" className="ghost-button small chat-macro-invite" aria-haspopup="dialog"
            onClick={() => props.macroTools?.reviewInvitation?.(props.message.id)}>
            <Dices size={15} aria-hidden="true" /> {t("Review {0}", invitation.name)}
          </button>
        : <small className="chat-recipient-line">{t("Roll invitation unavailable")}</small>)}
      {props.message.visibility === "whisper" && recipientLabel && <p className="chat-recipient-line">{t("To")} <bdi>{recipientLabel}</bdi></p>}
      {props.message.rollId && !props.roll && !props.rollConcealed && <p className="chat-recipient-line">{t("Roll result is not available in this snapshot.")}</p>}
      {moderationStatus && <p className="chat-action-status" role="status">{moderationStatus}</p>}
    </article>
  );
});

export function RollMessageCard(props: { campaignId: string; onDamageRoll?: ChatRailProps["onDamageRoll"]; message: ChatMessage; roll: DiceRoll; concealed?: boolean; onRepeat?(): void }) {
  const [verification, setVerification] = useState<DiceRollVerification | undefined>();
  const [verificationStatus, setVerificationStatus] = useState("");
  const [detailOpen, setDetailOpen] = useState(false);
  const label = props.roll.label || (!props.concealed && props.message.body) || "Roll";
  const inline = !props.concealed && inlineRollParts(props.message, props.roll);
  const highlight = props.concealed ? null : rollHighlight(props.roll.terms);
  const range = props.concealed ? undefined : safeProbabilityRange(props.roll.formula);
  const className = ["chat-roll-card", highlight ? `chat-roll-card-${highlight}` : "", props.concealed ? "chat-roll-card-pending" : ""].filter(Boolean).join(" ");
  const verify = async () => {
    if (props.concealed) return;
    setVerificationStatus(t("Replaying recorded roll"));
    try {
      const result = await verifyDiceRoll(props.campaignId, props.roll.id);
      setVerification(result);
      setVerificationStatus(result.verified ? t("Replay matched total {0}", formatNumber(result.expected.total)) : t("Replay failed: {0}", diceVerificationReasonLabel(result.reason)));
    } catch (error) {
      setVerification(undefined);
      setVerificationStatus(t("Failed: {0}", errorMessage(error)));
    }
  };
  return (
    <div id={campaignSearchAnchorId("roll", props.roll.id)} className={className} aria-busy={props.concealed ? "true" : undefined} tabIndex={-1}>
      {inline && <p className="chat-body chat-inline-result">{inline.before}<strong>{inline.total}</strong>{inline.after}</p>}
      <button
        className="chat-roll-summary"
        type="button"
        aria-expanded={detailOpen}
        aria-label={props.concealed ? t("Roll result pending") : t("{0}: rolled {1} for {2}. Toggle breakdown.", label, props.roll.formula, props.roll.total)}
        disabled={props.concealed}
        onClick={() => setDetailOpen((open) => !open)}
      >
        <span className="chat-roll-kind">{props.roll.visibility === "gm_only" ? t("GM Roll") : t("Roll")}</span>
        {!inline && <strong className="chat-roll-label">{label}</strong>}
        <code className="chat-roll-formula">{props.roll.formula}{range ? ` (${formatNumber(range.min)}-${formatNumber(range.max)})` : ""}</code>
        {highlight && (
          <em className={`chat-roll-flag chat-roll-flag-${highlight}`} aria-label={highlight === "crit" ? t("Natural 20") : t("Natural 1")}>
            {highlight === "crit" ? t("Nat 20") : t("Nat 1")}
          </em>
        )}
        {!inline && <strong className="chat-roll-total" aria-hidden="true">{props.concealed ? "..." : formatNumber(props.roll.total)}</strong>}
        {!props.concealed && <ChevronDown className={detailOpen ? "chat-roll-chevron open" : "chat-roll-chevron"} size={14} aria-hidden="true" />}
      </button>
      {detailOpen && !props.concealed && (
        <div className="chat-roll-detail">
          <div className="chat-roll-dice" aria-label={t("Dice term breakdown")}>
            {props.roll.terms.map((term, index) => {
              const termTotal = rollTermTotal(term);
              const termHighlight = rollTermHighlight(term);
              return (
                <span className={termHighlight ? `chat-roll-die chat-roll-die-${termHighlight}` : "chat-roll-die"} key={`${props.roll.id}-${index}`}>
                  <strong>{termTotal === undefined ? formatRollTermName(term, index) : formatNumber(termTotal)}</strong>
                  <span>{formatRollTermName(term, index)}</span>
                  <small>{formatRollTermDetail(term)}</small>
                </span>
              );
            })}
          </div>
          <div className="chat-roll-verification">
            {props.onRepeat && <button className="ghost-button small" type="button" aria-haspopup="dialog" onClick={props.onRepeat}>
              <Dices size={13} aria-hidden="true" /> {t("Roll again")}
            </button>}
            {props.onDamageRoll && publicDamageRoll(props.campaignId, props.message, props.roll, Boolean(props.concealed)) &&
              <button className="ghost-button small" type="button" aria-haspopup="dialog"
                onClick={() => props.onDamageRoll?.(props.message, props.roll)}>{t("Use total as damage")}</button>}
            {props.roll.fairness && <button className="ghost-button small" type="button" onClick={() => void verify()}>
              <Check size={13} /> {t("Replay recorded roll")}
            </button>}
            {verificationStatus && (
              <span className={verification?.verified ? "verification-status verified" : "verification-status"} role="status">
                {verificationStatus}
              </span>
            )}
            <small className="chat-roll-replay-scope">{props.roll.fairness ? t("Checks stored roll consistency with no pre-roll host commitment.") : t("No replay data for this roll.")}</small>
          </div>
        </div>
      )}
    </div>
  );
}


export function diceVerificationReasonLabel(reason: DiceRollVerification["reason"]): string {
  switch (reason) {
    case "fairness_unavailable":
      return "replay metadata missing";
    case "unsupported_algorithm":
      return "unsupported algorithm";
    case "seed_hash_mismatch":
      return "seed hash mismatch";
    case "formula_unparseable":
      return "formula could not be replayed";
    case "result_mismatch":
      return "result mismatch";
    default:
      return "verification unavailable";
  }
}


type ComposerProps = Pick<ChatRailProps, "command" | "onDraftReady" | "chatDraftStatus" | "commandAudience" | "setCommand" | "replyTarget" | "replyAudience" | "inlinePreview" | "currentUserId" | "onSubmitCommand" | "onClearReply"> & ChatVoiceProps & {
  pickingSpeaker?: boolean;
  pickSpeaker?(open: boolean): void;
  whisper?: WhisperSettings;
  inputId?: string;
  memberNames: ReadonlyMap<string, string>;
};

export function ChatComposer(props: ComposerProps) {
  const [submitStatus, setSubmitStatus] = useState("");
  const [confirmClear, setClearing] = useState(false);
  const [choosingWhisper, setChoosingWhisper] = useState(false);
  const replyHint = useId();
  const audienceHint = useId();
  const inlineHint = useId();
  const speakerHint = useId();
  const commandHint = useId();
  const lengthHint = useId();
  const messageInput = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (messageInput.current) props.onDraftReady?.(messageInput.current);
  }, [props.onDraftReady]);
  const { speaker, speakerOptions, onSpeakAs } = props;
  const canChoose = Boolean(onSpeakAs && speakerOptions?.length);
  const picking = Boolean(canChoose && props.pickingSpeaker);
  function chooseSpeaker(actor?: ChatSpeaker) {
    onSpeakAs?.(actor);
    props.pickSpeaker?.(false);
    messageInput.current?.focus();
  }
  const { replyTarget, replyAudience, commandAudience, inlinePreview, whisper } = props;
  const choosing = Boolean(choosingWhisper && whisper);
  const privateDraft = Boolean(replyAudience && props.command.trim());
  const clearing = privateDraft && confirmClear;
  const bodyProblem = useMemo(() => {
    if (props.command.length <= chatBodyLimit) return;
    const parsed = parseChatCommand(props.command);
    return parsed?.kind === "chat" ? chatBodyError(parsed.body) : undefined;
  }, [props.command]);
  const tooLargeToSave = props.chatDraftStatus === "failed" && props.command.length > chatDraftLimit;
  const lengthNotice = tooLargeToSave
    ? `Over ${formatNumber(chatDraftLimit)} characters. Latest edits are only in this tab. ${bodyProblem ?? ""}` : bodyProblem;
  const blocked = Boolean(bodyProblem || (replyAudience && "error" in replyAudience) || (commandAudience && "error" in commandAudience)) || clearing || picking || choosing || Boolean(speaker?.error);
  const audienceLabel = (audience: Exclude<ChatAudience, { error: string }>) => {
    if (audience.visibility === "public") return "Everyone";
    if (audience.visibility === "whisper") return "Whisper to " + whisperNames(audience.recipientUserIds, props.memberNames) + " · Moderators can read";
    return replyTarget?.visibility === "gm_only" && replyTarget.userId !== props.currentUserId
      ? "GM only · The original author may not see this" : "You and the GMs";
  };
  const notice = !replyAudience ? undefined
    : clearing ? whisper?.selected ? "Remove the reply and keep the chosen whisper recipients?" : "Removing this audience could make your draft public."
    : "error" in replyAudience ? replyAudience.error : audienceLabel(replyAudience);
  const preview = blocked ? undefined : inlinePreview;
  const draftHint = commandAudience ? "error" in commandAudience ? commandAudience.error : audienceLabel(commandAudience)
    : props.chatDraftStatus === "restored" ? "Public draft restored · Review before sending"
    : props.chatDraftStatus === "saved" ? "Public draft saved on this device"
    : props.chatDraftStatus === "failed" || props.chatDraftStatus === "conflict" ? "Draft only in this tab. Check before closing." : "";
  const voiceAudience = replyAudience ?? commandAudience;
  const audienceVisible = (speaker && !speaker.error && !picking) || (preview && !("error" in preview));
  const showAudience = commandAudience && ("error" in commandAudience || !audienceVisible);
  const commandHelp = whisper?.selected
    ? "Include [[1d20+2]] to preview a roll for these recipients. Ctrl+Enter rolls and sends."
    : "Include [[1d20+2]] to preview a roll. Ctrl+Enter rolls and sends. Use /gm secret for the GMs or /w player message to whisper.";
  const hint = [replyTarget || notice ? replyHint : "", preview ? inlineHint : "", speaker && !picking ? speakerHint : "",
    showAudience ? audienceHint : "", lengthNotice ? lengthHint : "", props.command ? "" : commandHint].filter(Boolean).join(" ");
  const sending = submitStatus === t("Sending...");
  const submit = async (mode?: "inline") => {
    if (blocked || sending || (mode && (!preview || "error" in preview))) return;
    setSubmitStatus(t("Sending..."));
    try {
      await props.onSubmitCommand(mode);
      setSubmitStatus("");
    } catch (error) {
      setSubmitStatus(t("Send failed: {0}", errorMessage(error)));
    }
  };
  return (
    <form className="chat-composer-dock" aria-label={t("Chat composer")} onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      {whisper && choosing && <Suspense fallback={<span role="status">{t("Opening recipients…")}</span>}>
        <ChatWhisperDialog settings={whisper} userId={props.currentUserId} names={props.memberNames} reply={replyTarget}
          hasText={Boolean(props.command.trim())} close={() => setChoosingWhisper(false)} />
      </Suspense>}
      {(replyTarget || notice) && (
        <div className="chat-reply-draft" role="status" aria-label={t("Chat reply target")} data-blocked={blocked || undefined}>
          <div id={replyHint}>
            {notice && <strong>{notice}</strong>}
            {replyTarget && <span>{t("Replying to")} <bdi>{replyTarget.body.slice(0, 80)}</bdi></span>}
          </div>
          <div>
            {clearing && <button className="ghost-button small" type="button" onClick={() => setClearing(false)}>{t("Keep reply")}</button>}
            <button className="ghost-button small" type="button" onClick={() => {
              if (privateDraft && !clearing) return setClearing(true);
              setClearing(false);
              props.onClearReply();
            }}>{clearing ? t("Keep text only") : t("Clear")}</button>
          </div>
        </div>
      )}
      {picking ? <ChatSpeakerPicker options={speakerOptions!} disabled={sending} choose={chooseSpeaker} />
        : speaker && <div className="chat-speaker-preview">
          <div id={speakerHint} role={speaker.error ? "alert" : "status"}>
            {speaker.error || <>
              <strong>{t("As")} <bdi>{speaker.name}</bdi></strong> · {voiceAudience ? "error" in voiceAudience ? t("Check audience") : audienceLabel(voiceAudience) : t("Everyone")}
              <small>{t("One message · Your account name stays visible.")}</small>
            </>}
          </div>
          <button type="button" className="icon-button" disabled={sending} aria-label={t("Clear speaker")} title={t("Clear speaker")} onClick={() => chooseSpeaker()}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>}
      <div className="chat-composer-row">
        {canChoose || whisper ? <div className="chat-composer-tools">
          {canChoose && <button type="button" className="icon-button chat-speaker-button" title={t("Speak as a character")}
            disabled={sending} aria-label={t("Speak as a character")} aria-expanded={picking} onClick={() => props.pickSpeaker?.(!picking)}>
            <Drama size={17} aria-hidden="true" />
          </button>}
          {whisper && <button type="button" className="icon-button" aria-haspopup="dialog" aria-pressed={Boolean(whisper.selected)}
            title={t("Whisper recipients")} aria-label={t("Whisper recipients")} disabled={sending || picking}
            onClick={() => { setClearing(false); setChoosingWhisper(true); }}>
            <LockKeyhole size={16} aria-hidden="true" />
          </button>}
        </div> : <MessageSquare size={16} />}
        <span hidden id={commandHint}>{commandHelp}</span>
        <textarea
          ref={messageInput}
          dir="auto"
          id={props.inputId}
          aria-label={t("Chat message")}
          aria-describedby={hint || undefined}
          aria-invalid={bodyProblem ? true : undefined}
          value={props.command}
          placeholder={whisper?.selected ? t("Whisper…") : t("Message…")}
          title={props.command ? undefined : commandHelp}
          rows={2}
          onChange={(event) => { setClearing(false); props.setCommand(event.target.value); }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || composingKey(event.nativeEvent)) return;
            event.preventDefault();
            void submit(event.ctrlKey && props.command.includes("[[") ? "inline" : undefined);
          }}
        />
        <button className="icon-button chat-send-button" type="submit" title={preview ? t("Send as literal text") : t("Send chat command")} aria-label={t("Send chat command")} disabled={sending || blocked || !props.command.trim()}>
          <Send size={16} />
        </button>
      </div>
      {submitStatus && <p className="chat-action-status" role="alert">{submitStatus}</p>}
      {lengthNotice && <p className="chat-draft-status" role="status" id={lengthHint}>{lengthNotice}</p>}
      {showAudience && <p className="chat-draft-status" role="status" id={audienceHint}>{draftHint}</p>}
      {preview ? (
        <div className="chat-inline-preview">
          <div role="status" id={inlineHint}>
            {"error" in preview ? <span>{preview.error}</span> : <span><code>{preview.formula}</code>{!notice && " · " + audienceLabel(preview.audience)}</span>}
            <small>{"error" in preview ? t("Enter sends text.") : t("Enter sends text · Ctrl+Enter rolls")}</small>
          </div>
          {!("error" in preview) && <button type="button" className="ghost-button small" aria-keyshortcuts="Control+Enter"
            disabled={sending} onClick={() => void submit("inline")}><Dices size={14} aria-hidden="true" /> {t("Roll and send")}</button>}
        </div>
      ) : speaker || picking || showAudience || tooLargeToSave ? null
        : draftHint && props.chatDraftStatus !== "saved" ? <p className="chat-draft-status" role="status">{draftHint}</p>
        : <p className="chat-command-reference">{draftHint || t("/roll /r /gmroll /gm /w /me /ooc /macro")}</p>}
    </form>
  );
}


export function chatVisibilityLabel(visibility: ChatMessage["visibility"]): string {
  if (visibility === "gm_only") return "GM";
  if (visibility === "whisper") return "Whisper";
  return "Public";
}
