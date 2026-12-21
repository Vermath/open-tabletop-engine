import { dnd5eIndependentSpellOrigin } from "@open-tabletop/api-contracts/dnd-spells";
import {
  createId, type Actor, type Item,
  type Dnd5eSrdSpellPreparationChange, type Dnd5eSrdSpellPreparationPlan,
  type Dnd5eSrdSpellPreparationPreviewRequest,
} from "@open-tabletop/core";
import {
  dnd5eSrdCharacterLevel, dnd5eSrdClassSpellGrantData, dnd5eSrdPreparationClasses,
  previewDnd5eSrdSpellPreparation,
} from "@open-tabletop/system-sdk";
import { spellCompendiumId } from "./actor-spells.js";
import { campaignCompendiumEntry, compendiumItemData } from "./campaign-compendium.js";
import { isRecord } from "./route-input.js";
import { hashStableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";

type Grant = NonNullable<Dnd5eSrdSpellPreparationChange["grant"]>;
type Selection = Pick<Dnd5eSrdSpellPreparationPreviewRequest, "timing" | "selectedSpellIds" | "newClassSpells">;

function alreadyOwned(item: Item, entryId: string, className: string, ability: string, level: number) {
  if (spellCompendiumId(item) !== entryId) return false;
  const source = item.data.preparedForClass ?? item.data.spellcastingClass;
  // Different class grants have their own casting abilities and preparation.
  if (typeof source === "string" && source.trim()) return source.toLowerCase() === className.toLowerCase();
  if (dnd5eIndependentSpellOrigin(item.data, ability)) return false;
  return !(item.data.speciesSpell === true && typeof item.data.minimumCharacterLevel === "number" &&
    item.data.minimumCharacterLevel > level);
}

/** On apply the only source of new spell choices and ids is the server's
 * reviewed plan. Rebuild canonical items, then recheck capacity and timing
 * with the same planner as ordinary, already-owned spells. No writes here. */
export function planSpellPreparation(
  store: StateStore, actor: Actor, owned: Item[], input: Selection, reviewed?: unknown,
): { plan: Dnd5eSrdSpellPreparationPlan; additions: Item[] } | { error: string } {
  const newSpells = input.newClassSpells ?? [];
  if (input.newClassSpells === null || !Array.isArray(newSpells) || newSpells.length > 64 ||
      newSpells.some((choice) => !isRecord(choice) || Object.keys(choice).length !== 2 ||
        typeof choice.className !== "string" || typeof choice.compendiumEntryId !== "string")) {
    return { error: "Choose class spells by class name and compendium entry." };
  }
  if (reviewed !== undefined && !Array.isArray(reviewed)) return { error: "Review the spell changes again." };
  const choices = Array.isArray(reviewed)
    ? reviewed.flatMap((change) => isRecord(change) && isRecord(change.grant)
      ? [{ className: change.grant.className, compendiumEntryId: change.compendiumEntryId, itemId: change.itemId }]
      : [])
    : newSpells.map((choice) => ({ ...choice, itemId: createId("itm") }));

  const additions: Item[] = [];
  const grants = new Map<string, Grant>();
  const classes = choices.length ? dnd5eSrdPreparationClasses(actor) : [];
  const characterLevel = dnd5eSrdCharacterLevel(actor);
  for (const { className, compendiumEntryId, itemId } of choices) {
    const profile = classes.find((entry) => entry.className === className && entry.canChooseClassSpells);
    if (!profile) return { error: "This character cannot add spells from that class list on a Long Rest." };
    if (typeof itemId !== "string" || !itemId || grants.has(itemId) || store.state.items.some((item) => item.id === itemId)) {
      return { error: "The new spell is already on a sheet. Reload and review the changes." };
    }
    const entry = typeof compendiumEntryId === "string" && campaignCompendiumEntry(store, actor.campaignId, actor.systemId, compendiumEntryId);
    if (!entry || entry.type !== "spell" || !Array.isArray(entry.data.classes) ||
        !entry.data.classes.some((name) => typeof name === "string" && name.toLowerCase() === profile.className.toLowerCase()) ||
        typeof entry.data.level !== "number" || !Number.isInteger(entry.data.level) || entry.data.level < 1 ||
        entry.data.level > profile.maxSpellLevel) {
      return { error: "Choose an SRD spell on the " + profile.className + " list from level 1 to " + profile.maxSpellLevel + "." };
    }
    const grant = dnd5eSrdClassSpellGrantData({
      compendiumEntryId: entry.id, className: profile.className, selectedAtLevel: profile.classLevel, prepared: false,
    });
    const sameSource = (item: Item) => alreadyOwned(item, entry.id, profile.className, grant.spellcastingAbility, characterLevel);
    if (owned.some(sameSource) || additions.some(sameSource)) {
      return { error: entry.name + " is already on this list. Select that copy instead." };
    }
    additions.push({
      id: itemId, campaignId: actor.campaignId, systemId: actor.systemId, actorId: actor.id,
      name: entry.name, type: "spell", data: { ...compendiumItemData(entry), ...grant },
      createdAt: actor.updatedAt, updatedAt: actor.updatedAt,
    });
    grants.set(itemId, { className: profile.className, level: entry.data.level, contentVersion: entry.provenance.contentVersion });
  }
  const plan = previewDnd5eSrdSpellPreparation(actor, [...owned, ...additions], {
    selectedSpellIds: reviewed ? input.selectedSpellIds : [...input.selectedSpellIds, ...grants.keys()],
    timing: input.timing,
  });
  for (const change of plan.changes) {
    const grant = grants.get(change.itemId);
    if (grant) change.grant = grant;
  }
  if (reviewed && hashStableJson(reviewed) !== hashStableJson(plan.changes)) {
    return { error: "The spell list changed. Review preparation again." };
  }
  return { plan, additions };
}
