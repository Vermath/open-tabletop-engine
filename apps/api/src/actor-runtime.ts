import type { Actor, Item } from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID,
  type SystemActionUseOptions,
  DND_5E_SRD_VERSION,
  dnd5eSrdCalculationExplanation,
  dnd5eSrdCastingRequestError,
  dnd5eSrdPactLevel,
  buildDnd5eSrdCalculationOverrideContext,
  type Dnd5eSrdCalculationOverrideContext,
} from "@open-tabletop/system-sdk";
import { declarativeRuntimeForActor, isDeclarativeSystem } from "./declarative-system-host.js";
import type { StateStore } from "./store.js";
import { systemSheet, systemQuickRolls } from "./system-catalog.js";

export function calculationOverrideContextForActor(store: StateStore, actor: Actor, items: Item[]): Dnd5eSrdCalculationOverrideContext | undefined {
  if (actor.systemId !== DND_5E_SRD_SYSTEM_ID) return undefined;
  const active = store.state.calculationOverrides.filter(
    (entry) => entry.campaignId === actor.campaignId && entry.actorId === actor.id && !entry.clearedAt,
  );
  // The sheet and action lists can be used directly unless an override needs
  // validation against the full explanation, including stale base values.
  if (active.length === 0) return { actorId: actor.id, rulesVersion: DND_5E_SRD_VERSION, effective: [], rejected: [] };
  return buildDnd5eSrdCalculationOverrideContext(dnd5eSrdCalculationExplanation(actor, items), active);
}

export function systemSheetForStore(store: StateStore, actor: Actor, items: Item[]) {
  if (isDeclarativeSystem(store.state, actor.systemId)) return declarativeRuntimeForActor(store.state, actor).sheet(structuredClone(actor));
  return systemSheet(actor, items, calculationOverrideContextForActor(store, actor, items));
}

export function systemQuickRollsForStore(
  store: StateStore,
  actor: Actor,
  items: Item[],
  calculationContext = calculationOverrideContextForActor(store, actor, items),
): Array<{ id: string; label: string; formula: string }> {
  if (isDeclarativeSystem(store.state, actor.systemId))
    return declarativeRuntimeForActor(store.state, actor)
      .quickRolls(structuredClone(actor))
      .flatMap((roll) => (roll.available && roll.formula !== undefined ? [{ id: roll.id, label: roll.label, formula: roll.formula }] : []));
  return systemQuickRolls(actor, items, calculationContext);
}

export function systemActionOptions(
  spellSlotLevel: number | undefined,
  resourceAmount?: number,
  useFreeResource?: boolean,
  casting?: Pick<SystemActionUseOptions, "ritualCast" | "usePactSlot">,
): SystemActionUseOptions {
  return {
    spellSlotLevel, resourceAmount, useFreeResource,
    ...(casting?.ritualCast !== undefined ? { ritualCast: casting.ritualCast } : {}),
    ...(casting?.usePactSlot !== undefined ? { usePactSlot: casting.usePactSlot } : {})
  };
}

export function systemCastingRequestError(systemId: string, body: Record<string, unknown>): string | undefined {
  const smite = body.rollId === "feature-divine-smite-damage";
  if (systemId === DND_5E_SRD_SYSTEM_ID && typeof body.rollId === "string" && (body.rollId.startsWith("spell-") || smite)) {
    // Legacy formula-only rolls cap a high slot at 9. Never coerce an
    // invalid payment, prepared action or applied effect into a legal one.
    const slot = body.spellSlotLevel;
    const formulaOnly = !smite && !body.consumeResources && !body.applyEffect && !body.prepare &&
      body.preparedPreviewKey === undefined && body.weaponMastery === undefined && body.continuationId === undefined;
    if (slot !== undefined && (typeof slot !== "number" || !Number.isInteger(slot) || slot < 1 || (slot > 9 && !formulaOnly))) {
      return "Choose a whole spell slot level from 1 to 9.";
    }
    if (body.useFreeResource !== undefined && typeof body.useFreeResource !== "boolean") return "useFreeResource must be a boolean.";
    if (slot !== undefined && body.useFreeResource) return "Choose one casting resource, either a slot or a free cast.";
  }
  if (body.ritualCast === undefined && body.usePactSlot === undefined) return;
  if (systemId !== DND_5E_SRD_SYSTEM_ID) return "Ritual and Pact Magic casting require the D&D SRD system.";
  if (body.preparedPreviewKey !== undefined) return "Casting choices are already bound to the reviewed action.";
  return dnd5eSrdCastingRequestError(body);
}

export function controlledCreatureSlotLevel(actor: Actor, options: SystemActionUseOptions): number | undefined {
  return options.usePactSlot ? dnd5eSrdPactLevel(actor) : options.spellSlotLevel;
}
