import type { Actor, CompendiumCatalogEntry } from "@open-tabletop/api-contracts";
import { dnd5eSrdActorClassLevels } from "./dnd-class-levels.js";
import { dnd5eSrdSpellcastingClassProfile } from "./dnd-spell-grants.js";
import { dndCastFields } from "./dnd-homebrew-abilities.js";
import { DND_5E_SRD_SYSTEM_ID } from "./dnd-static-content.js";

const mentalAbilities = new Set(["intelligence", "wisdom", "charisma"]);

export function dndHomebrewCastingAbility(actor: Actor, className: string): string | undefined {
  if (!Array.isArray(actor.data.dnd5eCustomClasses)) return;
  const entry = actor.data.dnd5eCustomClasses.find((choice) => choice?.type === "class"
    && choice.provenance?.sourceKind === "user" && choice.provenance?.systemId === DND_5E_SRD_SYSTEM_ID
    && choice.data?.customContentKind === "class" && choice.data.builderSchemaVersion === "1.0.0"
    && typeof choice.name === "string" && choice.name.toLowerCase() === className.toLowerCase());
  if (!entry || entry.data.spellcastingProgression === "none") return;
  if (mentalAbilities.has(entry.data.spellcastingAbility)) return entry.data.spellcastingAbility;
  const primary = entry.data.primaryAbilities;
  return (Array.isArray(primary) && primary.find((ability) => mentalAbilities.has(ability))) || "intelligence";
}

/** The ability a class uses for its save DCs, or the character's best guess. */
export const dndHomebrewClassAbility = (actor: Actor, className?: string) => castingAbility(actor, className ? [className] : undefined);

function castingAbility(actor: Actor, allowedClasses: unknown) {
  const allowed = Array.isArray(allowedClasses) ? allowedClasses.map((name) => String(name).toLowerCase()) : [];
  for (const { className, level } of dnd5eSrdActorClassLevels(actor)) {
    if (allowed.length && !allowed.includes(className.toLowerCase())) continue;
    const ability = dnd5eSrdSpellcastingClassProfile(className, level)?.spellcastingAbility ?? dndHomebrewCastingAbility(actor, className);
    if (ability) return ability;
  }
  return "intelligence";
}

/** Adapt a builder entry once, when making an owned copy. Never change the campaign original. */
export function dndHomebrewEquipmentData(entry: CompendiumCatalogEntry, actor?: Actor): Record<string, unknown> {
  const data = structuredClone(entry.data);
  if (data.customContentKind !== entry.type || data.builderSchemaVersion !== "1.0.0" ||
      entry.provenance.sourceKind !== "user" || entry.provenance.systemId !== DND_5E_SRD_SYSTEM_ID) return data;
  if (entry.type === "spell") {
    if (!data.spellcastingAbility && actor) data.spellcastingAbility = castingAbility(actor, data.classes);
    if (data.attackType) data.spellAttack = true;
    if (data.saveAbility) data.save = { ability: data.saveAbility, ...(data.saveSuccess === "half" ? { success: "half" } : {}) };
    // A GM grant never consumes one of the class's selective preparation slots.
    data.prepared = true;
    data.alwaysPrepared = true;
    if (data.level === 0) data.cantrip = true;
    Object.assign(data, dndCastFields(data));
    if (!data.boost && !data.condition && !data.conditionsEnded && !data.resistance && !data.immunity && !data.attackType && !data.damageFormula && !data.healingFormula && !data.saveAbility) data.effects = [entry.summary];
  } else if (entry.type === "item") {
    if (data.category === "consumable") data.consumable = true;
    if (data.category === "weapon" && data.damageFormula) {
      data.damage = data.damageFormula;
      // The action engine emits one roll for each field. A weapon adds its ability exactly once.
      delete data.damageFormula;
      data.ability ??= data.weaponKind === "ranged" ? "dexterity" : "strength";
    }
    if (typeof data.ammunitionType === "string") {
      const ammunition = data.ammunitionType.trim().toLowerCase().replace(/s$/, "");
      if (["arrow", "bolt", "bullet", "needle"].includes(ammunition)) {
        data.ammunition = ammunition;
        if (data.category === "weapon") data.properties = [...new Set([...(Array.isArray(data.properties) ? data.properties : []), "ammunition"])];
      }
    }
    if (data.category === "armor" && data.armorClass && data.armorType) {
      if (data.armorType === "shield") {
        data.armorKind = "shield";
        data.armorBonus = data.armorClass;
        delete data.armorType;
      } else {
        data.armorBase = data.armorClass;
        if (data.armorType === "medium") data.dexCap = 2;
        if (data.armorType === "heavy") data.dexBonus = false;
      }
    }
  }
  return data;
}
