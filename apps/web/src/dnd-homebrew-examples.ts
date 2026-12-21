import { blankCustomInput, type CustomInput, type DndCustomContentKind } from "./dnd-custom-content-draft.js";

// Original, editable examples that can be assembled into a single character.
// Offer only on untouched forms. Loading one never publishes an entry.
const examples: Partial<Record<DndCustomContentKind, { name: string; summary: string; data: Record<string, unknown> }>> = {
  class: {
    name: "Lockkeeper", summary: "A river guide who reads currents and protects the crew.",
    data: {
      description: "Keep your crew safe by listening to the water. Wisdom guides your spells.",
      primaryAbilities: ["wisdom"], savingThrows: ["wisdom", "dexterity"], skillChoiceCount: 2,
      skillProficiencies: ["nature", "perception", "insight", "medicine"], spellcastingProgression: "full",
      spellcastingAbility: "wisdom", multiclassPrerequisites: [{ ability: "wisdom", minimum: 13 }],
      features: [
        { level: 1, name: "Sound the channel", description: "Roll to learn the depth of water in feet down to the rolled total.",
          roll: { formula: "2d6+5", timing: "action", effect: "roll" } },
        { level: 2, name: "Mooring knot", description: "Your knots hold fast in rough water until you call them loose." },
      ],
    },
  },
  subclass: {
    name: "Ninth Lock", summary: "Maintain the hidden floodgates of an old city.",
    data: {
      parentClass: "Lockkeeper", selectionLevel: 3, description: "Listen for a gate turning where there is no wall.",
      features: [{ level: 3, name: "Slipstream", description: "Once per long rest, release a burst of river water at a creature within 15 feet.",
        roll: { formula: "2d6", timing: "action", effect: "damage", damageType: "bludgeoning" } }],
    },
  },
  species: {
    name: "Otterfolk", summary: "Webbed hands and a gift for diving.",
    data: {
      description: "Your people build floating homes and keep maps of the riverbed.", sizeOptions: ["medium", "small"],
      speed: { walk: 25, swim: 35 }, languages: "Common, River signs",
      traits: [{ name: "Deep breath", description: "You can hold your breath underwater for ten minutes." }],
    },
  },
  background: {
    name: "Boater", summary: "You grew up ferrying goods between islands.",
    data: {
      description: "You know which lights to follow when fog settles on the shoals.",
      abilityScoreOptions: ["wisdom", "constitution", "dexterity"], skillProficiencies: ["survival", "animal-handling"],
      toolProficiency: "Navigator’s tools", originFeat: "Steady hands", startingGp: 5,
    },
  },
  feat: {
    name: "Steady hands", summary: "Climb wet rigging and secure a moving load.",
    data: {
      category: "origin", description: "Working on slippery decks taught you to trust a good handhold.",
      grantedSkill: "athletics", benefits: [{ name: "Sure grip", description: "You gain proficiency in Athletics." }],
    },
  },
  item: {
    name: "Reed spear", summary: "A light fishing spear with a braided cord.",
    data: {
      category: "weapon", weaponKind: "melee", weaponCategory: "simple", description: "It floats point down when dropped in water.",
      weightLb: 2, costGp: 2, damageFormula: "1d6", damageType: "piercing", ability: "strength",
    },
  },
  spell: {
    name: "River stone", summary: "A chip of ice leaps from your palm.",
    data: {
      level: 1, classes: "Lockkeeper", description: "Make a ranged spell attack against one creature. On a hit the stone bursts into frost.",
      range: "60 ft", attackType: "ranged", damageType: "cold", damageFormula: "2d6",
    },
  },
};

export function homebrewExample(kind: DndCustomContentKind): CustomInput | undefined {
  const example = examples[kind];
  if (!example) return;
  const blank = blankCustomInput(kind);
  return { ...blank, name: example.name, summary: example.summary, data: { ...blank.data, ...structuredClone(example.data) } };
}
