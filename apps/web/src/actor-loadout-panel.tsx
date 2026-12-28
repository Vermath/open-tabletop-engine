import type { Actor, Combat, Dnd5eSrdSpellPreparationMutationResult, Item } from "@open-tabletop/core";
import { Boxes, Check, Eraser, KeyRound, Plus, WandSparkles } from "lucide-react";
import type { CSSProperties, DragEvent as ReactDragEvent } from "react";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { isDndInventoryWeapon, isItemEquipped, itemDisplayLabel, itemEquippedLabel, itemPreparedLabel, weaponNeedsEquipmentChoice } from "./actor-sheet-data.js";
import { errorMessage, formatNumber, numericValue, recordValue, stringArrayValue, titleCaseLabel } from "./sheet-format.js";
import { hasItemDropData, readItemDropData, writeItemDropData } from "./token-drag.js";
import { dnd5eGearUses, dnd5eInventoryItem, dnd5eInventoryMetadata } from "@open-tabletop/api-contracts/dnd-gear";
import { DeferredPanel, LazyDndInventoryCommercePanel } from "./deferred-panels.js";
import { gearDrop, gearReadyDuringRefresh, inventoryLayout, looseInventoryItem, type DndGearContext } from "./dnd-gear.js";
import { GearControls, GearSummary } from "./dnd-gear-controls.js";
import { ConsumableControls, type DoseControls } from "./consumable-controls.js";
import { DndSpellPreparationPanel, type SpellPreparationOptions } from "./dnd-spell-preparation-panel.js";

import { loadoutFilters, type ActorLoadoutFilter } from "./actor-sheet-preferences.js";
import { t } from "./i18n.js";

export type { ActorLoadoutFilter } from "./actor-sheet-preferences.js";
export interface ActorAttunementChangeOptions { breakCurse?: boolean; overrideReason?: string }

interface LoadoutOperation {
  kind: "pending" | "success" | "error";
  message: string;
  retry?: {
    label: string;
    action: () => Promise<void>;
  };
}

export interface ActorLoadoutPanelProps {
  actor: Actor;
  actors: Actor[];
  items: Item[];
  commerce?: { combat?: Combat; canManageCampaign: boolean; canManageCombat: boolean };
  consumables?: DoseControls;
  requestedItemId?: string;
  search: string;
  filter: ActorLoadoutFilter;
  canUpdateActor: boolean;
  canManageActorRules?: boolean;
  onSearchChange(value: string): void;
  onFilterChange(value: ActorLoadoutFilter): void;
  onActorUpdated?(actor: Actor): void;
  updateItemData(item: Item, patch: Record<string, unknown>): Promise<void>;
  changeActorAttunement(actor: Actor, item: Item, attuned: boolean, options?: ActorAttunementChangeOptions): Promise<void>;
  assignItemToActor(item: Item, actor: Actor, quantity?: number): Promise<void>;
  spellPreparation?: SpellPreparationOptions;
  onSpellPreparationApplied(result: Dnd5eSrdSpellPreparationMutationResult): void;
}

export function actorLoadoutItemAnchorId(itemId: string): string {
  return `campaign-search-item-${encodeURIComponent(itemId)}`;
}

export function filterActorLoadoutItems(items: Item[], search: string, filter: ActorLoadoutFilter): Item[] {
  const normalizedSearch = search.trim().toLocaleLowerCase();
  return items.filter((item) => {
    const data = recordValue(item.data);
    const isMagic = item.type === "spell" || item.type === "talent" || item.type === "ritual";
    const matchesFilter =
      filter === "all" ||
      (filter === "equipped" && !isMagic && item.type !== "clue" && isItemEquipped(item)) ||
      (filter === "consumable" && (data.quantity !== undefined || data.consumable === true || dnd5eGearUses(item))) ||
      (filter === "magic" && isMagic);
    if (!matchesFilter) return false;
    if (!normalizedSearch) return true;
    return [item.name, item.type, String(data.category ?? ""), String(data.equipmentCategory ?? "")]
      .some((value) => value.toLocaleLowerCase().includes(normalizedSearch));
  });
}

export function actorLoadoutOperationError(label: string, error: unknown): string {
  return `${label} failed: ${errorMessage(error)}`;
}

export function ActorLoadoutPanel(props: ActorLoadoutPanelProps) {
  const { actor, commerce, items } = props;
  const revision = useMemo(() => commerce ? JSON.stringify(items
    .filter((item) => (item.actorId === actor.id || !item.actorId) && item.systemId === actor.systemId)
    .map((item) => [item.id, item.updatedAt])) : "", [actor.id, actor.systemId, items, Boolean(commerce)]);
  if (!commerce) return <LoadoutItems {...props} />;
  // The inspector and its Spellbook trigger stay mounted while the inventory loads.
  return <DeferredPanel label={t("Loadout")}>
    <LazyDndInventoryCommercePanel
      {...commerce}
      campaignId={actor.campaignId}
      actor={actor}
      canUpdateActor={props.canUpdateActor}
      revision={revision}
      renderLoadout={(gear) => <LoadoutItems {...props} gear={gear} />}
    />
  </DeferredPanel>;
}

function LoadoutItems({
  actor: sheetActor,
  actors,
  items: sheetItems,
  commerce,
  consumables,
  gear,
  requestedItemId,
  search,
  filter,
  canUpdateActor,
  canManageActorRules = false,
  onSearchChange,
  onFilterChange,
  onActorUpdated,
  updateItemData,
  changeActorAttunement,
  assignItemToActor,
  spellPreparation,
  onSpellPreparationApplied,
}: ActorLoadoutPanelProps & { gear?: DndGearContext }) {
  const actor = gear?.overview.actor ?? sheetActor;
  const sameActor = actor.id === sheetActor.id && actor.campaignId === sheetActor.campaignId;
  const actorInSync = sameActor && actor.updatedAt === sheetActor.updatedAt;
  // A stack transfer can refresh inventory before its live actor update arrives.
  useEffect(() => {
    if (sameActor && actor.updatedAt > sheetActor.updatedAt) onActorUpdated?.(actor);
  }, [actor, sameActor, sheetActor.updatedAt, onActorUpdated]);

  const physical = gear?.overview.actorItems;
  const items = useMemo(() => physical
    ? [...sheetItems.filter((item) => item.actorId !== actor.id || !dnd5eInventoryItem(item)), ...physical]
    : sheetItems, [actor.id, physical, sheetItems]);
  const [dragging, setDragging] = useState<Item>();
  const [assignItemId, setAssignItemId] = useState("");
  const [itemDropActive, setItemDropActive] = useState(false);
  const [operation, setOperation] = useState<LoadoutOperation>();
  const [curseBreakReasons, setCurseBreakReasons] = useState<Record<string, string>>({});
  const activeActorIdRef = useRef(actor.id);
  const assignItemRef = useRef<HTMLSelectElement | null>(null);
  const [usingDose, setUsingDose] = useState(false);
  const writePending = usingDose || operation?.kind === "pending" || Boolean(gear?.writing);
  const mutationPending = writePending || Boolean(gear?.loading);

  const doseControls = consumables && { ...consumables, use: async (...args: Parameters<DoseControls["use"]>) => {
    if (mutationPending) return;
    setUsingDose(true);
    try { await consumables.use(...args); }
    finally { setUsingDose(false); }
  } };
  const allowLoose = canUpdateActor && (!commerce || canManageActorRules);

  useEffect(() => {
    activeActorIdRef.current = actor.id;
    setAssignItemId("");
    setItemDropActive(false);
    setOperation(undefined);
    setCurseBreakReasons({});
  }, [actor.id]);

  const layout = useMemo(() => inventoryLayout(items.filter((item) =>
    item.actorId === actor.id && item.campaignId === actor.campaignId)), [items, actor.id, actor.campaignId]);
  // A refresh for another stack can arrive between pointer down and click.
  const matchingGear = useMemo(() => gear?.loading ? gearReadyDuringRefresh(actor, sheetItems, layout) : undefined,
    [gear?.loading, actor, sheetItems, layout]);
  const canUseGear = canUpdateActor && !writePending && actorInSync && (!commerce || Boolean(gear));
  const actorItems = layout.ordered;
  const unassignedItems = items.filter((item) => looseInventoryItem(item, actor));
  const recipients = actors.filter((target) => target.id !== actor.id && target.campaignId === actor.campaignId &&
    target.systemId === actor.systemId && (!commerce || canManageActorRules ||
      (actor.ownerUserId && actor.ownerUserId === target.ownerUserId)));
  const selectedAssignableItem = unassignedItems.find((item) => item.id === assignItemId);
  const inventory = actorItems.filter((item) => item.type !== "spell" && item.type !== "talent" && item.type !== "clue" && item.type !== "ritual");
  const magic = actorItems.filter((item) => item.type === "spell" || item.type === "talent" || item.type === "ritual");
  const filteredActorItems = filterActorLoadoutItems(actorItems, search, filter);
  const readyableGear = inventory.filter((item) => recordValue(item.data).equipped === false && !isDndInventoryWeapon(item) &&
    (!commerce || (dnd5eInventoryItem(item) && dnd5eInventoryMetadata(item).quantity > 0)));
  const preparableMagic = magic.filter((item) => {
    const data = recordValue(item.data);
    return data.prepared === false && data.alwaysPrepared !== true;
  });
  const attunement = gear?.overview.attunement;
  const restrictions = new Map(attunement?.restrictions.map((rule) => [rule.itemId, rule.reason]));
  const legacyAttunedItemIds = stringArrayValue(actor.data.attunedItemIds) ?? [];
  const attunedItemIds = new Set(
    legacyAttunedItemIds.length > 0
      ? legacyAttunedItemIds
      : (stringArrayValue(recordValue(actor.data.rulesEngine).attunedItemIds) ?? [])
  );

  const requestedItem = requestedItemId ? items.find((item) =>
    item.id === requestedItemId && (!item.actorId || item.actorId === actor.id)) : undefined;
  const revealRequestedItem = useEffectEvent(() => {
    if (!requestedItem) return;
    onFilterChange("all");
    onSearchChange(requestedItem.actorId ? requestedItem.name : "");
    if (!requestedItem.actorId) setAssignItemId(requestedItem.id);
  });
  const requestedId = requestedItem?.id;
  const assigned = Boolean(requestedItem?.actorId);
  useEffect(() => {
    if (!requestedId) return;
    revealRequestedItem();
    const frame = window.requestAnimationFrame(() => {
      const target = assigned ? document.getElementById(actorLoadoutItemAnchorId(requestedId)) : assignItemRef.current;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [actor.id, requestedId, assigned]);

  async function runOperation(label: string, action: () => Promise<void>): Promise<void> {
    const operationActorId = actor.id;
    setOperation({ kind: "pending", message: `${label}...` });
    try {
      await action();
      if (activeActorIdRef.current !== operationActorId) return;
      setOperation({ kind: "success", message: `${label} complete.` });
    } catch (error) {
      if (activeActorIdRef.current !== operationActorId) return;
      setOperation({
        kind: "error",
        message: actorLoadoutOperationError(label, error),
        retry: { label, action }
      });
    }
  }

  function retryOperation(): void {
    if (!operation?.retry) return;
    void runOperation(operation.retry.label, operation.retry.action);
  }

  function handleDrop(event: ReactDragEvent<HTMLElement>, target?: Item): void {
    if (!hasItemDropData(event.dataTransfer)) return;
    event.preventDefault();
    event.stopPropagation();
    setDragging(undefined);
    setItemDropActive(false);
    if (!canUpdateActor || mutationPending) return;
    const item = readItemDropData(event.dataTransfer, items);
    if (!item) {
      setOperation({ kind: "error", message: "The item changed. Drag the current item again." });
    } else if (item.actorId === actor.id) {
      const move = gear && gearDrop(layout, item, target);
      if (gear && move) gear.patch(move.item, move.patch, move.text);
      else if (target && target.id !== item.id) setOperation({ kind: "error", message: "Choose a compatible container or weapon." });
    } else if (allowLoose && looseInventoryItem(item, actor)) {
      void runOperation(`Assign ${item.name}`, () => assignItemToActor(item, actor));
    }
  }

  return (
    <section
      className={`operator-section ${itemDropActive ? "drop-active" : ""}`}
      aria-label={t("Actor loadout sheet")}
      aria-busy={mutationPending}
      onDragEnter={(event) => {
        if (!canUpdateActor || mutationPending || !hasItemDropData(event.dataTransfer)) return;
        event.preventDefault();
        setItemDropActive(true);
      }}
      onDragOver={(event) => {
        if (!canUpdateActor || mutationPending || !hasItemDropData(event.dataTransfer)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setItemDropActive(false);
      }}
      onDrop={handleDrop}
    >
      <div className="operator-heading">
        <div className="section-title">{t("Loadout")}</div>
        <strong>{t("{0} items", formatNumber(actorItems.length))}</strong>
      </div>
      {gear && <GearSummary gear={gear} />}
      {operation && (
        <div className="import-status" role={operation.kind === "error" ? "alert" : "status"} aria-live={operation.kind === "error" ? "assertive" : "polite"}>
          <strong>{operation.kind === "error" ? t("Loadout update failed") : t("Loadout update")}</strong>
          <span>{operation.message}</span>
          {operation.retry && (
            <button className="ghost-button small" type="button" onClick={retryOperation}>
              {t("Retry")}
            </button>
          )}
        </div>
      )}
      {unassignedItems.length > 0 && (
        <div className="operator-row tool-call-row" aria-label={t("Assign item to actor")}>
          <select ref={assignItemRef} aria-label={t("Unassigned item")} value={selectedAssignableItem?.id ?? ""} onChange={(event) => setAssignItemId(event.target.value)}>
            <option value="">{t("Select loose item")}</option>
            {unassignedItems.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <button
            className="ghost-button"
            type="button"
            disabled={!selectedAssignableItem || !allowLoose || mutationPending}
            onClick={() => {
              if (!selectedAssignableItem) return;
              void runOperation(`Assign ${selectedAssignableItem.name}`, async () => {
                await assignItemToActor(selectedAssignableItem, actor);
                setAssignItemId("");
              });
            }}
          >
            <Plus size={14} /> {t("Assign selected item")}
          </button>
        </div>
      )}
      {unassignedItems.length > 0 && (
        <div className="loose-item-tray" aria-label={t("Loose item drag tray")}>
          {unassignedItems.map((item) => (
            <button
              className="loose-item-chip"
              key={item.id}
              type="button"
              draggable={allowLoose && !mutationPending}
              aria-label={t("Drag {0} to actor loadout", item.name)}
              title={allowLoose ? t("Drag item onto the loadout sheet") : t("Requires actor.update")}
              disabled={!allowLoose || mutationPending}
              onDragStart={(event) => writeItemDropData(event.dataTransfer, item)}
            >
              <Boxes size={14} />
              <span>{item.name}</span>
            </button>
          ))}
        </div>
      )}
      <div className="asset-pressure-list" role="region" aria-label={t("Inventory management")}>
        <div className="admin-form-grid">
          <label>
            <span>{t("Search")}</span>
            <input aria-label={t("Inventory search")} value={search} placeholder={t("Item, type, category")} onChange={(event) => onSearchChange(event.target.value)} />
          </label>
          <label>
            <span>{t("Filter")}</span>
            <select aria-label={t("Inventory filter")} value={filter} onChange={(event) => onFilterChange(event.target.value as ActorLoadoutFilter)}>
              {Object.entries(loadoutFilters).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
        <div className="admin-meta">
          <span>{t("{0} shown", formatNumber(filteredActorItems.length))}</span>
          <span>{t("{0} gear", formatNumber(inventory.length))}</span>
          <span>{formatNumber(actorItems.filter((item) => recordValue(item.data).quantity !== undefined).length)} consumables</span>
          <span>{t("{0} magic", formatNumber(magic.length))}</span>
        </div>
        {actorItems.length > 0 && filteredActorItems.length === 0 && <div className="empty-state compact">{t("No loadout items match the current search and filter.")}</div>}
        <div className="button-row">
          <button
            className="ghost-button"
            type="button"
            disabled={!canUpdateActor || mutationPending || readyableGear.length === 0}
            title={actor.systemId === "dnd-5e-srd" ? t("Equip weapons individually using their Equipped checkboxes.") : undefined}
            onClick={() => void runOperation("Ready carried gear", () => Promise.all(readyableGear.map((item) => updateItemData(item, { equipped: true }))).then(() => undefined))}
          >
            <Check size={14} /> {t("Ready carried gear")}
          </button>
          {actor.systemId !== "dnd-5e-srd" && (
            <button
              className="ghost-button"
              type="button"
              disabled={!canUpdateActor || mutationPending || preparableMagic.length === 0}
              onClick={() => void runOperation("Prepare magic", () => Promise.all(preparableMagic.map((item) => updateItemData(item, { prepared: true }))).then(() => undefined))}
            >
              <WandSparkles size={14} /> {t("Prepare magic")}
            </button>
          )}
        </div>
      </div>
      {actor.systemId === "dnd-5e-srd" && (actorSpellsExist(magic) || spellPreparation?.classes?.some((entry) => entry.canChooseClassSpells)) && (
        <DndSpellPreparationPanel
          {...spellPreparation}
          campaignId={actor.campaignId}
          actor={sheetActor}
          items={sheetItems}
          canUpdateActor={canUpdateActor}
          onApplied={onSpellPreparationApplied}
        />
      )}
      {gear && canUpdateActor && (
        <div className={`gear-drop-root ${dragging && gearDrop(layout, dragging) ? "gear-drop-target" : ""}`}
          onDrop={(event) => handleDrop(event)}>{t("Drop a packed item here to carry it directly")}</div>
      )}
      {actorItems.length === 0 ? (
        <div className="empty-state compact">{t("No inventory, spells, talents, clues, or rituals on this actor.")}</div>
      ) : filteredActorItems.length === 0 ? null : (
        filteredActorItems.map((item) => {
          const data = recordValue(item.data);
          const isSpellLike = item.type === "spell" || item.type === "ritual" || item.type === "talent";
          const physicalItem = Boolean(commerce && dnd5eInventoryItem(item));
          const gearDisabled = !canUseGear || (matchingGear !== undefined && !matchingGear.has(item.id));
          const isGearLike = commerce ? physicalItem : !isSpellLike && item.type !== "clue";
          const amount = dnd5eInventoryMetadata(item).quantity;
          const emptyGear = !amount && (physicalItem || isDndInventoryWeapon(item));
          const choiceHintId = weaponNeedsEquipmentChoice(item) ? `equipment-choice-${encodeURIComponent(item.id)}` : undefined;
          const setEquipped = (equipped: boolean) => runOperation(`${equipped ? "Equip" : "Stow"} ${item.name}`,
            () => updateItemData(item, { equipped }));
          const depth = layout.depth.get(item.id) ?? 0;
          const target = Boolean(dragging && gear && gearDrop(layout, dragging, item));
          const requiresAttunement = actor.systemId === "dnd-5e-srd" && (data.requiresAttunement === true || (typeof data.attunementRequirement === "string" && data.attunementRequirement.trim().length > 0));
          const isAttuned = attunedItemIds.has(item.id);
          const isCursedAttunement = data.cursed === true || data.cursePersistsAfterRemovingShield === true || data.cannotUnattune === true || data.cannotVoluntarilyEndAttunement === true;
          const inactive = attunement?.inactiveAttunedItemIds.includes(item.id);
          const restriction = requiresAttunement && !isAttuned && attunement ?
            restrictions.get(item.id) ?? (attunedItemIds.size >= attunement.limit ? "All attunement slots are full." : "") : "";
          const curseBreakReason = curseBreakReasons[item.id] ?? "";
          return (
            <article id={actorLoadoutItemAnchorId(item.id)} tabIndex={-1} aria-label={t("{0} loadout item", item.name)}
              className={`operator-item admin-item ${depth ? "gear-nested" : ""} ${target ? "gear-drop-target" : ""}`}
              style={depth ? { "--gear-depth": depth } as CSSProperties : undefined}
              key={item.id}
              draggable={canUpdateActor && !mutationPending && (!commerce || (physicalItem && Boolean(gear) && amount > 0))}
              onDragStart={(event) => { writeItemDropData(event.dataTransfer, item); setDragging(item); }}
              onDragEnd={() => { setDragging(undefined); setItemDropActive(false); }}
              onDrop={(event) => handleDrop(event, item)}
            >
              <div className="operator-row">
                <span>{titleCaseLabel(item.type)}</span>
                <strong>{itemDisplayLabel(item)}</strong>
              </div>
              <div className="admin-meta">
                {data.level !== undefined && <span>{t("level {0}", String(data.level))}</span>}
                {data.category !== undefined && <span>{String(data.category)}</span>}
                {!physicalItem && data.quantity !== undefined && <span>{t("quantity {0}", String(data.quantity))}</span>}
                <span>{itemPreparedLabel(item)}</span>
                <span>{itemEquippedLabel(item)}</span>
                {requiresAttunement && <span>{isAttuned ? t("Attuned") : t("Attunement required")}</span>}
                {inactive && <span className="status-warn">{t("Inactive above the limit")}</span>}
                {requiresAttunement && typeof data.attunementRequirement === "string" && <span>{data.attunementRequirement}</span>}
              </div>
              <div className="button-row">
                {isSpellLike && (actor.systemId !== "dnd-5e-srd" || item.type !== "spell") && (
                  <label className="inline-check">
                    <input
                      aria-label={t("{0} prepared", item.name)}
                      type="checkbox"
                      checked={data.prepared !== false}
                      disabled={!canUpdateActor || mutationPending || data.alwaysPrepared === true}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        void runOperation(`${checked ? "Prepare" : "Unprepare"} ${item.name}`, () => updateItemData(item, { prepared: checked }));
                      }}
                    />
                    <span>{data.alwaysPrepared === true ? t("Always prepared") : t("Prepared")}</span>
                  </label>
                )}
                {isGearLike && (
                  <label className="inline-check">
                    <input
                      aria-label={t("{0} equipped", item.name)}
                      aria-describedby={choiceHintId}
                      type="checkbox"
                      checked={isItemEquipped(item) && !emptyGear}
                      disabled={!canUpdateActor || mutationPending || emptyGear}
                      onChange={(event) => void setEquipped(event.currentTarget.checked)}
                    />
                    <span>{t("Equipped")}</span>
                  </label>
                )}
                {choiceHintId && (
                  <>
                    <button className="ghost-button" type="button" aria-label={t("Stow {0}", item.name)} aria-describedby={choiceHintId}
                      disabled={!canUpdateActor || mutationPending} onClick={() => void setEquipped(false)}>{t("Stow")}</button>
                    <small id={choiceHintId}>{t("Passive bonuses may still apply. Stow to turn them off.")}</small>
                  </>
                )}
                {!commerce && data.quantity !== undefined && (
                  <label>
                    <span>{t("Qty")}</span>
                    <input
                      key={`${item.id}:${item.updatedAt}:${String(data.quantity)}`}
                      aria-label={t("{0} quantity", item.name)}
                      type="number"
                      min={0}
                      defaultValue={numericValue(data.quantity, 1)}
                      disabled={!canUpdateActor || mutationPending}
                      onBlur={(event) => {
                        const requestedQuantity = Number(event.currentTarget.value);
                        const quantity = Number.isFinite(requestedQuantity)
                          ? Math.max(0, Math.floor(requestedQuantity))
                          : numericValue(data.quantity, 1);
                        void runOperation(`Update ${item.name} quantity`, () => updateItemData(item, { quantity }));
                      }}
                    />
                  </label>
                )}
                {!commerce && data.quantity !== undefined && (
                  <>
                    <button
                      className="ghost-button"
                      type="button"
                      disabled={!canUpdateActor || mutationPending || numericValue(data.quantity, 1) <= 0}
                      onClick={() => void runOperation(`Spend one ${item.name}`, () => updateItemData(item, { quantity: Math.max(0, Math.floor(numericValue(data.quantity, 1) - 1)) }))}
                    >
                      <Eraser size={14} /> {t("Spend one")}
                    </button>
                    <button
                      className="ghost-button"
                      type="button"
                      disabled={!canUpdateActor || mutationPending}
                      onClick={() => void runOperation(`Add one ${item.name}`, () => updateItemData(item, { quantity: Math.max(0, Math.floor(numericValue(data.quantity, 1) + 1)) }))}
                    >
                      <Plus size={14} /> {t("Add one")}
                    </button>
                  </>
                )}
                {requiresAttunement && (
                  <>
                    {restriction && <span className="status-warn">{restriction}</span>}
                    {restriction && canManageActorRules && (
                      <label>{t("GM attunement ruling")}
                        <input aria-label={t("{0} attunement override reason", item.name)} type="text" maxLength={500} required
                          value={curseBreakReason} disabled={mutationPending} placeholder={t("Reason for this exception")}
                          onChange={(event) => setCurseBreakReasons((current) => ({ ...current, [item.id]: event.currentTarget.value }))} />
                      </label>
                    )}
                    {isAttuned && isCursedAttunement && (
                      <label>
                        <span>{t("Curse-break ruling")}</span>
                        <input
                          aria-label={t("{0} curse-break reason", item.name)}
                          type="text"
                          maxLength={500}
                          value={curseBreakReason}
                          disabled={!canManageActorRules || mutationPending}
                          placeholder={t("Remove Curse, equivalent effect, or documented table ruling")}
                          onChange={(event) => setCurseBreakReasons((current) => ({ ...current, [item.id]: event.currentTarget.value }))}
                        />
                      </label>
                    )}
                    <button
                      className="ghost-button"
                      type="button"
                      disabled={gearDisabled || (!isAttuned && amount < 1) ||
                        (Boolean(restriction || (isAttuned && isCursedAttunement)) && (!canManageActorRules || !curseBreakReason.trim()))}
                      onClick={() => void runOperation(
                        `${isAttuned ? isCursedAttunement ? "Break curse and unattune" : "Unattune" : "Attune"} ${item.name}`,
                        () => changeActorAttunement(actor, item, !isAttuned, isAttuned && isCursedAttunement
                          ? { breakCurse: true, overrideReason: curseBreakReason.trim() }
                          : restriction ? { overrideReason: curseBreakReason.trim() } : undefined)
                      )}
                    >
                      <KeyRound size={14} /> {isAttuned ? isCursedAttunement ? t("Break curse & unattune") : t("Unattune") : t("Attune")}
                    </button>
                  </>
                )}
                {!physicalItem && canUpdateActor && (!commerce || canManageActorRules) && recipients.length > 0 && (
                  <label>
                    <span>{t("Give to")}</span>
                    <select
                      aria-label={t("Give {0} to actor", item.name)}
                      defaultValue=""
                      disabled={mutationPending}
                      onChange={(event) => {
                        const nextActor = recipients.find((candidate) => candidate.id === event.currentTarget.value);
                        event.currentTarget.value = "";
                        if (nextActor) void runOperation(`Give ${item.name} to ${nextActor.name}`, () => assignItemToActor(item, nextActor));
                      }}
                    >
                      <option value="">{t("Actor")}</option>
                      {recipients.map((candidate) => (
                        <option key={candidate.id} value={candidate.id}>{candidate.name}</option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              {gear && physicalItem && doseControls && data.consumable === true && <ConsumableControls
                key={item.updatedAt} actor={actor} item={item} combat={commerce?.combat} controls={doseControls}
                disabled={!canUpdateActor || mutationPending || !actorInSync}
                active={!requiresAttunement || (isAttuned && !inactive)} />}
              {gear && physicalItem && <GearControls
                item={item} layout={layout} gear={gear} disabled={gearDisabled}
                attuned={isAttuned} canSpend={!requiresAttunement || (isAttuned && !inactive)} recipients={recipients}
                give={(recipient, count) => void runOperation(`Give ${item.name} to ${recipient.name}`, () => assignItemToActor(item, recipient, count))}
              />}
            </article>
          );
        })
      )}
    </section>
  );
}

function actorSpellsExist(items: Item[]): boolean {
  return items.some((item) => item.type === "spell");
}
