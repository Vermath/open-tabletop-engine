import { usePaletteTarget } from "./palette-launch.js";
import type { Actor, DeclarativeActorSheet, Item, MapAsset, PermissionName, RollableTable, Token } from "@open-tabletop/core";
import { Backpack, BookOpen, ChevronRight, Columns3, Map, MessageCircle, Pencil, Plus, Scan, Swords } from "lucide-react";
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ActorVitals, ReadyActions, readyActions } from "./action-bar.js";
import { actorActionOptions, itemDisplayLabel } from "./actor-sheet-data.js";
import { hotbarItemRolls, hotbarRolls, useHotbarSheets } from "./hotbar-actor-sheets.js";
import { DeferredPanel } from "./deferred-panels.js";
import {
  activeHotbarPage, canOpenHotbarActor, hotbarAttackTarget, hotbarChange, hotbarItems, hotbarPagePrefix, hotbarPages,
  hotbarShortcut, hotbarTokens, readHotbarPage, saveHotbarPage, writeHotbar, type HotbarPage, type HotbarPin,
} from "./personal-hotbar-state.js";
import { privateMacro, type MacroControls } from "./dice-macro-state.js";
import type { ActorActionCommitOptions } from "./workspace-types.js";
import "./personal-hotbar.css";
import { t } from "./i18n.js";

const HotbarItemCard = lazy(async () => ({ default: (await import("./personal-hotbar-item.js")).HotbarItemCard }));
const HotbarTargetChoice = lazy(async () => ({ default: (await import("./personal-hotbar-item.js")).HotbarTargetChoice }));
const HotbarEditor = lazy(() => import("./personal-hotbar-editor.js"));
type ItemPin = Extract<HotbarPin, { kind: "item" }>;
type ActorPin = Extract<HotbarPin, { kind: "actor" }> & { itemId?: string };

interface Props {
  storagePrefix: string;
  campaignId: string;
  userId: string;
  actors: Actor[];
  selectedActorId?: string;
  sceneId: string;
  tokens: Token[];
  selectedTokenId?: string;
  items: Item[];
  assets: readonly MapAsset[];
  savedFormulas: string[];
  macroTools?: MacroControls;
  tables: RollableTable[];
  onDrawTable(tableId: string, visibility: RollableTable["visibility"]): Promise<void>;
  permissions: PermissionName[];
  onActorRoll(rollId: string, options: ActorActionCommitOptions, actor: Actor): Promise<void>;
  onDeclarativeRoll(sheet: DeclarativeActorSheet, rollId: string): Promise<void>;
  onDiceRoll(formula: string): Promise<void>;
  onOpenActor(id: string): void;
  onSelectToken(id: string): void;
  onDraftChat(draft: "gm" | "emote"): void;
  onError(error: unknown): void;
}

/** Keep whole controls in view without removing offscreen keyboard shortcuts.
 * The arrow advances a row at a time. Touch and keyboard scrolling still snap. */
function HotbarPages({ children, count, slots = false }: { children: ReactNode; count: number; slots?: boolean }) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const measure = () => setWidth(element.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);
  const buttons = (room: number) => Math.max(1, Math.floor((room + 4) / (slots ? 110 : 158)));
  const overflow = width > 0 && buttons(width) < count;
  const columns = buttons(overflow ? width - 48 : width);
  const label = slots ? t("Next hotbar slots") : t("Next actions");
  return <div className="hotbar-pages" ref={frame} style={{ "--hotbar-columns": columns } as CSSProperties}>
    {children}
    {overflow && <button type="button" className="ghost-button hotbar-next" title={label} aria-label={label} onClick={() => {
      const row = frame.current?.firstElementChild;
      if (!row) return;
      row.scrollLeft = row.scrollLeft + row.clientWidth >= row.scrollWidth - 1 ? 0 : row.scrollLeft + row.clientWidth + 4;
    }}><ChevronRight size={18} aria-hidden="true" /></button>}
  </div>;
}

export function PersonalHotbar(props: Props) {
  const { storagePrefix } = props;
  const [{ page, pins, pinned }, setPage] = useState(() => readHotbarPage(storagePrefix, activeHotbarPage(storagePrefix)));
  const prefix = hotbarPagePrefix(storagePrefix, page);
  const [editIndex, setEditIndex] = useState<number>();
  const [itemRequest, showItem] = useState<ItemPin>();
  const [targetRequest, setTargetRequest] = useState<{ pin: ActorPin; sceneId: string }>();
  const [busy, setBusy] = useState(false);
  const [slotsOpen, setSlotsOpen] = useState(false);
  usePaletteTarget("hotbar", !busy, () => setEditIndex(0));
  const toggle = useRef<HTMLButtonElement>(null);
  const pending = useRef(false);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const canRoll = props.permissions.includes("dice.roll");
  const canWriteChat = props.permissions.includes("chat.write");
  const canDraft = canWriteChat && props.permissions.includes("chat.read");
  const canManage = props.permissions.includes("campaign.update");
  const actors = props.actors.filter((actor) => actor.campaignId === props.campaignId && canOpenHotbarActor(actor, props.userId, props.permissions));
  const tokens = hotbarTokens(props.sceneId, props.tokens, props.actors, props.userId, props.permissions);
  const tables = props.tables.filter((table) => canRoll && canWriteChat && table.campaignId === props.campaignId && (table.visibility === "public" || canManage));
  const requested = new Set(pins.flatMap((pin) => pin?.kind === "actor" ? [pin.actorId] : []));
  // Nothing pinned to this page: offer what the selected character can do.
  // A player who has not picked one gets their own, starting with whoever is on this map.
  const own = canManage ? [] : actors.filter((actor) => actor.ownerUserId === props.userId && actor.type === "character");
  const ready = pins.some(Boolean) ? undefined : actors.find((actor) => actor.id === props.selectedActorId)
    ?? own.find((actor) => props.tokens.some((token) => token.sceneId === props.sceneId && token.actorId === actor.id)) ?? own[0];
  if (ready) requested.add(ready.id);
  if (itemRequest) requested.add(itemRequest.actorId);
  if (targetRequest) requested.add(targetRequest.pin.actorId);
  const sheets = useHotbarSheets(canRoll ? actors : [], props.items, requested);

  function changePage(next: HotbarPage) {
    if (pending.current || next === page) return;
    saveHotbarPage(storagePrefix, next);
    setPage(readHotbarPage(storagePrefix, next));
    buttons.current[0]?.parentElement?.scrollTo({ left: 0 });
  }
  function save(index: number, pin?: HotbarPin) {
    try {
      writeHotbar(prefix, index, pin);
      setEditIndex(undefined);
    } catch {
      props.onError(new Error("Your browser could not save this hotbar slot."));
    }
  }
  useEffect(() => {
    function refresh() {
      // A page change and a slot write can arrive together. Keep the tab's latest page.
      setPage((current) => readHotbarPage(storagePrefix, current.page));
    }
    function reload(event: StorageEvent) {
      if (!event.key || event.key.startsWith(storagePrefix)) refresh();
    }
    function reloadLocal(event: Event) {
      const { detail } = event as CustomEvent<unknown>;
      if (typeof detail === "string" && detail.startsWith(storagePrefix)) refresh();
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) refresh();
    }
    window.addEventListener("storage", reload);
    window.addEventListener(hotbarChange, reloadLocal);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("storage", reload);
      window.removeEventListener(hotbarChange, reloadLocal);
      window.removeEventListener("pageshow", restore);
    };
  }, [storagePrefix]);
  // Number keys must work in the same commit that re-enables the slots.
  useLayoutEffect(() => {
    if (editIndex !== undefined || busy || itemRequest || targetRequest) return;
    function activateKey(event: KeyboardEvent) {
      const shortcut = hotbarShortcut(event);
      const row = toggle.current?.parentElement;
      if (!shortcut || !row?.getClientRects().length || getComputedStyle(row).visibility !== "visible") return;
      if (shortcut.page) {
        event.preventDefault();
        if (toggle.current?.getClientRects().length) setSlotsOpen(true);
        changePage(shortcut.page);
        return;
      }
      const button = buttons.current[shortcut.slot];
      if (!button?.getClientRects().length || button.disabled || !button.hasAttribute("data-assigned")) return;
      event.preventDefault();
      button.click();
    }
    window.addEventListener("keydown", activateKey);
    return () => window.removeEventListener("keydown", activateKey);
  }, [editIndex, busy, itemRequest, targetRequest, page]);

  function bagItem(pin: ItemPin) {
    const actor = actors.find((candidate) => candidate.id === pin.actorId);
    const item = actor && hotbarItems(actor, props.items).find((candidate) => candidate.id === pin.itemId);
    if (actor && item) return { actor, item };
  }

  function actorAction(pin: ActorPin, chosenTarget?: string) {
    if (!canRoll) return;
    const actor = actors.find((candidate) => candidate.id === pin.actorId);
    if (!actor) return;
    const sheet = sheets.resultFor(actor.id)?.sheet;
    const roll = hotbarRolls(actor, sheet, canWriteChat).find((entry) => entry.id === pin.rollId);
    if (!sheet || !roll) return;
    const items = hotbarItems(actor, props.items);
    if (pin.itemId) {
      const item = items.find((entry) => entry.id === pin.itemId);
      if (!item || !hotbarItemRolls(actor, item, sheet).some((row) => row.id === roll.id)) return;
    }
    return { label: roll.label, detail: actor.name, run: async () => {
      if (sheet.kind === "declarative-v1") return props.onDeclarativeRoll(sheet, roll.id);
      const action = actorActionOptions(actor, items).some((entry) => entry.rollId === roll.id);
      if (!action) return props.onActorRoll(roll.id, { consumeResources: false }, actor);
      const descriptor = sheet.quickRolls.find((entry) => entry.id === roll.id)?.metadata;
      const offensive = descriptor?.effectKind === "attack" || descriptor?.effectKind === "damage" || /-(attack|damage)$/.test(roll.id);
      let targetActorId: string | undefined;
      if (offensive && String(descriptor?.range ?? "").toLowerCase() !== "self") {
        targetActorId = chosenTarget ?? hotbarAttackTarget(props.userId, props.sceneId, props.tokens, props.actors, actor.id, props.selectedTokenId);
        if (targetActorId === undefined) {
          setTargetRequest({ pin, sceneId: props.sceneId });
          return;
        }
      }
      return props.onActorRoll(roll.id, { targetActorId: targetActorId || undefined, consumeResources: true, oneStep: !pin.itemId }, actor);
    } };
  }

  function resolve(pin: HotbarPin) {
    if (pin.kind === "actor") return actorAction(pin);
    if (pin.kind === "sheet") {
      const actor = actors.find((candidate) => candidate.id === pin.actorId);
      return actor && { label: actor.name, detail: "Open sheet", icon: BookOpen, run: () => props.onOpenActor(actor.id) };
    }
    if (pin.kind === "item") {
      const card = bagItem(pin);
      return card && { label: itemDisplayLabel(card.item), detail: card.actor.name, icon: Backpack, run: () => showItem(pin) };
    }
    if (pin.kind === "token") {
      const token = tokens.find((candidate) => candidate.id === pin.tokenId && candidate.sceneId === pin.sceneId);
      return token && { label: token.name, detail: "Select token", icon: Scan, run: () => {
        props.onSelectToken(token.id);
        const boardToken = document.querySelector<HTMLButtonElement>(`button.token[data-token-id="${CSS.escape(token.id)}"]`);
        boardToken?.focus({ preventScroll: true });
        boardToken?.scrollIntoView({ block: "nearest", inline: "nearest" });
      } };
    }
    if (pin.kind === "chat") {
      if (canDraft) return { label: pin.draft === "gm" ? "Message GMs" : "Emote", detail: "Draft", icon: MessageCircle, run: () => props.onDraftChat(pin.draft) };
      return;
    }
    if (!canRoll) return;
    if (pin.kind === "formula") return { label: pin.formula, run: () => props.onDiceRoll(pin.formula) };
    if (pin.kind === "table") {
      const table = tables.find((entry) => entry.id === pin.tableId);
      if (!table || (table.visibility === "gm_only" && pin.visibility !== "gm_only") || (pin.visibility === "gm_only" && !canManage)) return;
      return { label: table.name, detail: pin.visibility === "gm_only" ? "GM only" : "Public", run: () => props.onDrawTable(table.id, pin.visibility) };
    }
    const tools = props.macroTools;
    const macro = tools?.entries.find((item) => item.id === pin.macroId && item.scope === (pin.personal ? "device" : "campaign"));
    if (tools && macro) return { label: macro.name, detail: pin.privateOnly || privateMacro(macro) ? "GM only" : undefined,
      run: () => tools.run(macro, pin.privateOnly) };
  }
  async function activate(run: () => void | Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try { await run(); } catch (error) { props.onError(error); }
    finally { pending.current = false; setBusy(false); }
  }
  const offered = ready && canRoll ? readyActions(ready, hotbarItems(ready, props.items), sheets.resultFor(ready.id)?.sheet, canWriteChat) : [];
  const quickActions = !pinned && ready;
  const card = itemRequest && bagItem(itemRequest);
  const cardResult = card && sheets.resultFor(card.actor.id);
  const targetPin = targetRequest?.sceneId === props.sceneId ? targetRequest.pin : undefined;
  const targetAction = targetPin && actorAction(targetPin);
  useEffect(() => {
    if (itemRequest && !card) showItem(undefined);
    if (targetRequest && (!targetPin || !targetAction)) setTargetRequest(undefined);
  }, [itemRequest, !!card, targetRequest, !!targetPin, !!targetAction]);
  return <>
    {(ready || pinned) && <div className="personal-hotbar" role="group" data-ready={ready ? true : undefined} data-pinned={pinned || undefined} data-player={!canManage || undefined} aria-label={t("Personal action hotbar")} data-mobile-mode={slotsOpen ? "slots" : "map"}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !slotsOpen || !toggle.current?.getClientRects().length || event.target instanceof HTMLSelectElement) return;
        event.stopPropagation();
        setSlotsOpen(false);
        toggle.current.focus({ preventScroll: true });
      }}>
      <button type="button" className="hotbar-switch" ref={toggle} aria-expanded={slotsOpen} disabled={busy}
        aria-keyshortcuts={slotsOpen ? "Escape" : "Shift+1 Shift+2 Shift+3"}
        title={slotsOpen ? t("Return to map tools") : quickActions ? t("Actions for {0}", quickActions.name) : t("Show {0} hotbar", page)}
        aria-label={slotsOpen ? t("Show map tools") : quickActions ? t("Actions for {0}", quickActions.name) : t("Show hotbar slots")} onClick={() => setSlotsOpen(!slotsOpen)}>
        {slotsOpen ? <Map size={16} aria-hidden="true" /> : quickActions ? <Swords size={16} aria-hidden="true" /> : <Columns3 size={16} aria-hidden="true" />}
        <span>{slotsOpen ? t("Map") : quickActions ? t("Actions") : t("Slots")}</span>
      </button>
      {pinned && <select aria-label={t("Hotbar page")} aria-keyshortcuts="Shift+1 Shift+2 Shift+3" value={page} disabled={busy}
        title={t("Shift+1 Play · Shift+2 Combat · Shift+3 Social")} onChange={(event) => changePage(event.target.value as HotbarPage)}>
        {hotbarPages.map((name) => <option key={name}>{name}</option>)}
      </select>}
      <span className="sr-only" role="status">{t("{0} hotbar. Use keys 1 through 6 for this page.", page)}</span>
      {ready ? <div className="action-bar">
        <ActorVitals actor={ready} token={props.tokens.find((token) => token.actorId === ready.id && token.sceneId === props.sceneId)}
          items={hotbarItems(ready, props.items)} assets={props.assets} onOpen={() => props.onOpenActor(ready.id)} />
        <HotbarPages key={ready.id} count={Math.min(6, offered.length)}>
          <ReadyActions actions={offered} disabled={busy} onMore={() => props.onOpenActor(ready.id)} onRun={(rollId) => {
            const action = actorAction({ kind: "actor", actorId: ready.id, rollId });
            if (action) void activate(action.run);
          }} />
        </HotbarPages>
      </div> : <HotbarPages count={pins.length} slots><div className="hotbar-slots">
        {pins.map((pin, index) => {
          const action = pin && resolve(pin);
          const Icon = action && "icon" in action ? action.icon : undefined;
          const label = pin ? action?.label ?? "Unavailable" : "Assign";
          const title = `Slot ${index + 1}: ${label}${action?.detail ? ` (${action.detail})` : ""}`;
          return <button type="button" className="ghost-button" key={index} ref={(button) => { buttons.current[index] = button; }} data-assigned={pin ? true : undefined}
            aria-label={title} title={title} aria-keyshortcuts={pin ? String(index + 1) : undefined} disabled={busy || Boolean(pin && !action)}
            onClick={() => action ? void activate(action.run) : setEditIndex(index)}>
            <kbd>{index + 1}</kbd>{Icon && <Icon size={14} aria-hidden="true" />}{pin ? <span>{label}</span> : <Plus size={12} aria-hidden="true" />}
          </button>;
        })}
      </div></HotbarPages>}
      <button className="icon-button" type="button" aria-label={t("Edit hotbar")} title={t("Edit hotbar")} disabled={busy} onClick={() => setEditIndex(0)}><Pencil size={15} /></button>
    </div>}
    {card && <DeferredPanel label={t("Bag item")} compact>
      <HotbarItemCard {...card} rolls={hotbarItemRolls(card.actor, card.item, cardResult?.sheet)}
        loading={canRoll && !cardResult} retry={cardResult?.error ? sheets.retry : undefined}
        onSheet={() => { showItem(undefined); props.onOpenActor(card.actor.id); }} close={() => showItem(undefined)}
        onUse={(rollId) => {
          const action = actorAction({ kind: "actor", actorId: card.actor.id, itemId: card.item.id, rollId });
          showItem(undefined);
          if (action) void activate(action.run);
        }} />
    </DeferredPanel>}
    {targetPin && targetAction && <DeferredPanel label={t("Target")} compact>
      <HotbarTargetChoice actorId={targetPin.actorId} action={targetAction.label} sceneId={props.sceneId} actors={props.actors} tokens={props.tokens} assets={props.assets}
        onCancel={() => setTargetRequest(undefined)} onChoose={(id) => {
          setTargetRequest(undefined);
          const action = actorAction(targetPin, id);
          if (action) void activate(action.run);
        }} />
    </DeferredPanel>}
    {editIndex !== undefined && <Suspense fallback={<span className="sr-only" role="status">{t("Loading shortcuts…")}</span>}>
      <HotbarEditor page={page} index={editIndex} pins={pins} actors={actors} items={props.items} selectedActorId={props.selectedActorId}
        tokens={tokens} selectedTokenId={props.selectedTokenId} savedFormulas={props.savedFormulas} tables={tables}
        macros={props.macroTools?.entries ?? []} canManage={canManage} canRoll={canRoll} canDraft={canDraft} canWriteChat={canWriteChat}
        save={save} close={() => setEditIndex(undefined)} />
    </Suspense>}
  </>;
}
