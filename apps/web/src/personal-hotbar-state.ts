import type { Actor, Item, PermissionName, Token } from "@open-tabletop/core";
import { parseDiceMacro, parseFormula } from "@open-tabletop/dice-engine";
import { canReadActorSheet } from "./actor-rails.js";

export const hotbarSize = 6;
export const hotbarChange = "otte:hotbar-change";
export const hotbarPages = ["Play", "Combat", "Social"] as const;
export type HotbarPage = typeof hotbarPages[number];
export type HotbarPin =
  | { kind: "actor"; actorId: string; rollId: string }
  | { kind: "sheet"; actorId: string }
  | { kind: "item"; actorId: string; itemId: string }
  | { kind: "token"; tokenId: string; sceneId: string }
  | { kind: "chat"; draft: "gm" | "emote" }
  | { kind: "formula"; formula: string }
  | { kind: "macro"; macroId: string; personal?: true; privateOnly?: true }
  | { kind: "table"; tableId: string; visibility: "gm_only" | "public" };

export function hotbarStoragePrefix(apiBase: string, userId: string, campaignId: string) {
  return `otte:hotbar:${JSON.stringify([apiBase, userId, campaignId])}:`;
}

// Keep legacy slots on Play. A different tab may be running another page
// while both tabs share the same saved shortcuts.
export function hotbarPagePrefix(base: string, page: HotbarPage) {
  return page === "Play" ? base : base + "page:" + page + ":";
}

export function activeHotbarPage(base: string): HotbarPage {
  try {
    const page = window.sessionStorage.getItem(base + "page");
    return hotbarPages.find((label) => label === page) ?? "Play";
  } catch { return "Play"; }
}

export function saveHotbarPage(base: string, page: HotbarPage) {
  try { window.sessionStorage.setItem(base + "page", page); }
  catch { /* The visible page still works without per-tab storage. */ }
}

export function validHotbarFormula(formula: string): boolean {
  try {
    if (formula.includes("@")) return parseDiceMacro(formula).terms.length > 0;
    return parseFormula(formula).length > 0;
  } catch {
    return false;
  }
}

function readPin(value: string | null): HotbarPin | undefined {
  if (!value) return;
  try {
    const pin = JSON.parse(value);
    if (pin?.kind === "formula" && typeof pin.formula === "string" && validHotbarFormula(pin.formula)) return { kind: "formula", formula: pin.formula };
    if (pin?.kind === "table" && typeof pin.tableId === "string" && pin.tableId && (pin.visibility === "public" || pin.visibility === "gm_only")) return { kind: "table", tableId: pin.tableId, visibility: pin.visibility };
    if (pin?.kind === "macro" && typeof pin.macroId === "string" && pin.macroId) {
      if ((pin.personal !== undefined && pin.personal !== true) || (pin.privateOnly !== undefined && pin.privateOnly !== true)) return;
      return { kind: "macro", macroId: pin.macroId, ...(pin.personal && { personal: true }), ...(pin.privateOnly && { privateOnly: true }) };
    }
    if (pin?.kind === "actor" && typeof pin.actorId === "string" && pin.actorId && typeof pin.rollId === "string" && pin.rollId) return { kind: "actor", actorId: pin.actorId, rollId: pin.rollId };
    if (pin?.kind === "sheet" && typeof pin.actorId === "string" && pin.actorId) return { kind: "sheet", actorId: pin.actorId };
    if (pin?.kind === "item" && typeof pin.actorId === "string" && pin.actorId && typeof pin.itemId === "string" && pin.itemId) return { kind: "item", actorId: pin.actorId, itemId: pin.itemId };
    if (pin?.kind === "token" && typeof pin.tokenId === "string" && pin.tokenId && typeof pin.sceneId === "string" && pin.sceneId) return { kind: "token", tokenId: pin.tokenId, sceneId: pin.sceneId };
    if (pin?.kind === "chat" && (pin.draft === "gm" || pin.draft === "emote")) return { kind: "chat", draft: pin.draft };
  } catch {
    // A damaged slot can be assigned again independently of the others.
  }
}

export function readHotbar(prefix: string): (HotbarPin | undefined)[] {
  return Array.from({ length: hotbarSize }, (_, index) => {
    try { return readPin(window.localStorage.getItem(prefix + index)); } catch { return undefined; }
  });
}

/** Only the active page needs the actual pins. Other pages contribute to the selector. */
export function readHotbarPage(base: string, page: HotbarPage) {
  const pins = readHotbar(hotbarPagePrefix(base, page));
  const pinned = pins.some(Boolean) || hotbarPages.some((other) =>
    other !== page && readHotbar(hotbarPagePrefix(base, other)).some(Boolean));
  return { page, pins, pinned };
}

export function writeHotbar(prefix: string, index: number, pin?: HotbarPin) {
  if (!Number.isInteger(index) || index < 0 || index >= hotbarSize) throw new Error("Choose a hotbar slot.");
  if (pin) {
    // Persist a reference and any public slot settings, never the source
    // character, fetched item details or a composed message.
    const reference = readPin(JSON.stringify(pin));
    if (!reference) throw new Error("Choose a valid shortcut.");
    window.localStorage.setItem(prefix + index, JSON.stringify(reference));
  } else window.localStorage.removeItem(prefix + index);
  // Storage events only reach other tabs. A macro may also be pinned from the current tab.
  window.dispatchEvent(new CustomEvent(hotbarChange, { detail: prefix }));
}

export function canOpenHotbarActor(actor: Actor, userId: string, permissions: PermissionName[]) {
  const owned = actor.ownerUserId === userId;
  return canReadActorSheet(actor, userId, permissions)
    && (permissions.includes("actor.update") || (owned && permissions.includes("actor.updateOwned")));
}

export function canUseHotbarActor(actor: Actor, userId: string, permissions: PermissionName[]) {
  return permissions.includes("dice.roll") && canOpenHotbarActor(actor, userId, permissions);
}

export function hotbarTokens(sceneId: string, tokens: Token[], actors: Actor[], userId: string, permissions: PermissionName[]) {
  if (!permissions.includes("scene.read") || !permissions.includes("token.read")) return [];
  const owned = new Set(actors.filter((actor) => actor.ownerUserId === userId).map((actor) => actor.id));
  return tokens.filter((token) => token.sceneId === sceneId && (permissions.includes("token.update") ||
    (permissions.includes("token.move") && (token.ownerUserIds?.includes(userId) || !!token.actorId && owned.has(token.actorId)))));
}

export function hotbarItems(actor: Actor, items: Item[]) {
  return items.filter((item) => item.campaignId === actor.campaignId && item.actorId === actor.id && item.systemId === actor.systemId);
}

/** The sheet permits the source and visible actors on this scene. Never infer self as an attack target. */
export function hotbarAttackTarget(userId: string, sceneId: string, tokens: Token[], actors: Actor[], sourceId: string, selectedTokenId?: string) {
  const candidates = tokens.filter((token) => token.sceneId === sceneId && token.actorId && actors.some((actor) => actor.id === token.actorId));
  const marked = new Set(candidates.filter((token) => token.targetedByUserIds?.includes(userId)).map((token) => token.actorId!));
  if (marked.size > 1) return;
  for (const actorId of marked) return actorId;
  const selected = candidates.find((token) => token.id === selectedTokenId)?.actorId;
  if (selected && selected !== sourceId) return selected;
}

export function hotbarShortcut(event: KeyboardEvent) {
  if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
  const key = event.shiftKey ? event.code?.replace(/^Digit/, "") : event.key;
  if (!key || key.length !== 1 || key < "1" || key > String(event.shiftKey ? hotbarPages.length : hotbarSize)) return;
  if (event.composedPath().some((node) => node instanceof Element && node.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="spinbutton"], [role="slider"], [role="dialog"], [role="menu"]'))) return;
  if (document.querySelector('dialog[open], [aria-modal="true"]')) return;
  const index = Number(key) - 1;
  return event.shiftKey ? { page: hotbarPages[index]! } : { slot: index };
}
