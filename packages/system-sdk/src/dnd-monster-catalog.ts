import { monsterCatalogEntries } from "./dnd-compendium-catalog.js";
import { DND_5E_SRD_MONSTER_STAT_BLOCKS, type Dnd5eSrdMonsterStatBlock } from "./dnd-monster-stat-blocks.js";
import { DND_5E_SRD_SYSTEM_ID } from "./dnd-static-content.js";
import type { EncounterThreat, EncounterThreatSelection } from "./index.js";

type IndexedThreat = EncounterThreat & { data: Dnd5eSrdMonsterStatBlock };
let bundledThreats: ReadonlyMap<string, IndexedThreat> | undefined;

// Build once, in encounter picker order. Clone at the public boundary so one
// actor or draft cannot mutate later lookups or other aliases of a stat block.
function threatIndex(): ReadonlyMap<string, IndexedThreat> {
  if (bundledThreats) return bundledThreats;
  const index = new Map<string, IndexedThreat>();
  for (const [id, name, role, summary, statBlockId = id] of threatDescriptions()) {
    const statBlock = DND_5E_SRD_MONSTER_STAT_BLOCKS[statBlockId];
    if (!statBlock) throw new Error(`Unknown SRD monster stat block: ${statBlockId}`);
    if (index.has(id)) throw new Error(`Duplicate SRD encounter threat: ${id}`);
    index.set(id, {
      id,
      systemId: DND_5E_SRD_SYSTEM_ID,
      name,
      summary,
      role,
      budget: statBlock.xp,
      challengeRating: statBlock.challengeRating,
      data: { ...statBlock },
    });
  }
  bundledThreats = index;
  return index;
}

export function dnd5eSrdMonsterCatalog() {
  return monsterCatalogEntries([...threatIndex().values()]);
}

export function dnd5eSrdEncounterThreat(id: string): EncounterThreat | undefined {
  const threat = threatIndex().get(id);
  return threat && copyThreat(threat);
}

/** Only offer the defense update for a matching stock source. Preserve any
 * custom trait text, since legacy sheets derive their defenses from it. */
export function stockMonsterDefenses(id: unknown, saved: Record<string, unknown>) {
  if (typeof id !== "string") return;
  const stock = threatIndex().get(id)?.data;
  if (!stock?.damageDefenses || stock.source !== saved.source || stock.size !== saved.size ||
      stock.creatureType !== saved.creatureType || stock.challengeRating !== saved.challengeRating) return;
  const prior = saved.traits ?? [];
  if (!Array.isArray(prior) || prior.length !== (stock.traits?.length ?? 0) ||
      stock.traits?.some((trait, index) => trait.name !== prior[index]?.name || trait.summary !== prior[index]?.summary)) return;
  return {
    damageDefenses: structuredClone(stock.damageDefenses),
    ...(stock.conditionImmunities && { conditionImmunities: [...stock.conditionImmunities] }),
  };
}

const damageTypes = new Set(["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"]);

/** "2d8+4+1d8 bludgeoning/lightning" reads one way: the weapon's dice, then the extra dice. A grapple or
 * a curse on the same hit is a separate ruling and leaves these numbers alone. Saves have their own rules. */
function plainMixedDamage(action: { attackBonus?: number; damageFormula?: string; damageType?: string }) {
  const types = action.damageType?.split("/") ?? [];
  const dice = /^(\d+(?:d\d+(?:\+\d+)?)?)\+(\d+d\d+)$/.exec(action.damageFormula ?? "");
  if (action.attackBonus === undefined || !dice || types.length !== 2 || !types.every((type) => damageTypes.has(type))) return;
  return types.map((damageType, index) => ({ damageType, formula: dice[index + 1]! }));
}

/** Older sheets predate per-type formulas. Resolve from the complete original
 * action, never from edited formulas or component annotations in a save. */
export function monsterDamageComponents(threatId: unknown, action: Record<string, unknown>) {
  if (typeof threatId !== "string" || typeof action.damageType !== "string" || !action.damageType.includes("/")) return;
  const source = threatIndex().get(threatId)?.data.actions.find((entry) => entry.name === action.name);
  const parts = source && (source.damageComponents ?? plainMixedDamage(source));
  if (!source || !parts) return;
  const keys = ["name", "kind", "range", "attackBonus", "damageFormula", "damageType"] as const;
  if (keys.some((key) => action[key] !== source[key]) ||
      Object.keys(action).some((key) => key !== "damageComponents" && !Object.hasOwn(source, key))) return;
  return parts.map((part) => ({ ...part }));
}

/** Only resolve the published attack on a matching sheet. An older or edited
 * action keeps its own dice and text. Never execute a bonus formula from a save. */
export function monsterHitRule(threatId: unknown, action: Record<string, unknown>) {
  if (typeof threatId !== "string" || !action.onHit || action.condition || action.save) return;
  const source = threatIndex().get(threatId)?.data.actions.find((entry) => entry.name === action.name);
  const keys = ["kind", "range", "attackBonus", "damageFormula", "damageType"] as const;
  if (!source?.onHit || keys.some((key) => action[key] !== source[key])) return;
  const saved = action.onHit as Partial<typeof source.onHit>;
  const rule = source.onHit;
  if (saved.maximumSize !== rule.maximumSize || saved.condition !== rule.condition || saved.killsAtZero !== rule.killsAtZero ||
      saved.charge?.distanceFt !== rule.charge?.distanceFt || saved.charge?.extraDamageFormula !== rule.charge?.extraDamageFormula) return;
  return structuredClone(rule);
}

export function dnd5eSrdEncounterThreats(): EncounterThreat[] {
  return Array.from(threatIndex().values(), copyThreat);
}

/** A plan shares one copy per selected ID. The empty selection defaults to the first picker entry. */
export function encounterPlanThreats(selections: readonly EncounterThreatSelection[]): EncounterThreat[] {
  const index = threatIndex();
  if (!selections.length) {
    const first = index.values().next().value;
    return first ? [copyThreat(first)] : [];
  }
  if (selections.length >= index.size) return dnd5eSrdEncounterThreats();
  const selected = new Set<IndexedThreat>();
  // Like the plan's flatMap, skip gaps in a partially filled selection.
  selections.forEach((selection) => {
    const threat = index.get(selection.id);
    if (threat) selected.add(threat);
  });
  return Array.from(selected, copyThreat);
}

// Copy the known mutable fields directly without serializing every block on each request.
function copyThreat(threat: IndexedThreat): EncounterThreat {
  const block = threat.data;
  const data = {
    ...block,
    abilities: { ...block.abilities },
    saves: { ...block.saves },
    senses: [...block.senses],
    languages: [...block.languages],
    actions: block.actions.map((action) => {
      const copy = { ...action };
      if (action.save) copy.save = { ...action.save };
      if (action.effects) copy.effects = [...action.effects];
      if (action.onHit) copy.onHit = structuredClone(action.onHit);
      if (action.damageComponents) copy.damageComponents = [{ ...action.damageComponents[0] }, { ...action.damageComponents[1] }];
      return copy;
    }),
  };
  if (block.damageDefenses) {
    const { immunity, resistance, vulnerability } = block.damageDefenses;
    data.damageDefenses = {
      ...(immunity && { immunity: [...immunity] }),
      ...(resistance && { resistance: [...resistance] }),
      ...(vulnerability && { vulnerability: [...vulnerability] }),
    };
  }
  if (block.conditionImmunities) data.conditionImmunities = [...block.conditionImmunities];
  if (block.skills) data.skills = { ...block.skills };
  if (block.gear) data.gear = [...block.gear];
  if (block.traits) data.traits = block.traits.map((trait) => ({ ...trait }));
  if (block.legendaryActions) {
    data.legendaryActions = { ...block.legendaryActions, options: [...block.legendaryActions.options] };
  }
  return { ...threat, data };
}

type ThreatDescription = [id: string, name: string, role: string, summary: string, statBlockId?: string];

function threatDescriptions(): ThreatDescription[] {
  return [
    ["aboleth", "Aboleth", "aberration", "CR 10 amphibious aberration with mucus disease, charm control, Psychic Drain, and legendary action metadata."],
    ["animated-armor", "Animated Armor", "construct", "CR 1 animated construct with False Appearance and Slam multiattack."],
    ["flying-sword", "Flying Sword", "construct", "CR 1/4 animated construct with hovering Longsword pressure."],
    ["rug-of-smothering", "Rug of Smothering", "construct", "CR 2 animated construct with Smother grapple and Damage Transfer pressure."],
    ["allosaurus", "Allosaurus", "beast", "CR 2 Large dinosaur with Perception, Bite, and charge-based Claws prone pressure."],
    ["ankylosaurus", "Ankylosaurus", "beast", "CR 3 Huge dinosaur with Tail multiattack and prone pressure."],
    ["ape", "Ape", "beast", "CR 1/2 climbing beast with Athletics, Perception, Fist multiattack, and rechargeable Rock."],
    ["archelon", "Archelon", "beast", "CR 4 amphibious swimming dinosaur with Stealth and repeated Bite attacks."],
    ["ankheg", "Ankheg", "monstrosity", "CR 2 burrowing monstrosity with grappling Bite and rechargeable Acid Spray."],
    ["assassin", "Assassin", "skirmisher", "CR 8 stealth humanoid with Assassinate, poisoned weapon attacks, and Smoke Bomb utility."],
    ["awakened-shrub", "Awakened Shrub", "plant", "CR 0 awakened plant with Fire vulnerability, Piercing resistance, and Rake damage."],
    ["awakened-tree", "Awakened Tree", "plant", "CR 2 awakened plant with Fire vulnerability, Bludgeoning/Piercing resistance, and reach Slam damage."],
    ["axe-beak", "Axe Beak", "monstrosity", "CR 1/4 fast-running monstrosity with Beak slashing pressure."],
    ["azer-sentinel", "Azer Sentinel", "elemental", "CR 2 elemental sentinel with Fire Aura, Illumination, and Burning Hammer fire damage."],
    ["behir", "Behir", "monstrosity", "CR 11 Huge monstrosity with Lightning immunity, Constrict restraint, Lightning Breath, and Swallow acid pressure."],
    ["baboon", "Baboon", "beast", "CR 0 climbing beast with Pack Tactics and Bite pressure."],
    ["badger", "Badger", "beast", "CR 0 burrowing beast with Poison resistance, Darkvision, Perception, and Bite pressure."],
    ["berserker", "Berserker", "humanoid", "CR 2 humanoid with Bloodied Frenzy and Greataxe pressure."],
    ["bat", "Bat", "beast", "CR 0 flying beast with Blindsight and Bite pressure."],
    ["blood-hawk", "Blood Hawk", "beast", "CR 1/8 flying beast with Pack Tactics, keen Perception, and Bloodied Beak pressure."],
    ["black-pudding", "Black Pudding", "ooze", "CR 4 corrosive ooze with damage and condition immunities, Dissolving Pseudopod, and Split reaction metadata."],
    ["blink-dog", "Blink Dog", "fey", "CR 1/4 fey scout with keen senses, Bite, and recharge Teleport."],
    ["boar", "Boar", "beast", "CR 1/4 charging beast with Bloodied Fury and prone Gore pressure."],
    ["bugbear-stalker", "Bugbear Stalker", "fey", "CR 3 goblinoid fey with Abduct, Javelin/Morningstar multiattack, and Quick Grapple."],
    ["bugbear-warrior", "Bugbear Warrior", "fey", "CR 1 goblinoid fey with Abduct, Grab, and Light Hammer grapple pressure."],
    ["bulette", "Bulette", "monstrosity", "CR 5 burrowing monstrosity with Bite multiattack, Deadly Leap, and Leap mobility metadata."],
    ["camel", "Camel", "beast", "CR 1/8 fast Large beast mount with sturdy Constitution and Bite pressure."],
    ["cat", "Cat", "beast", "CR 0 climbing beast scout with Darkvision, stealth, Jumper, and Scratch pressure."],
    ["centaur-trooper", "Centaur Trooper", "fey", "CR 2 Large fey trooper with Pike/Longbow multiattack and Trampling Charge."],
    ["chimera", "Chimera", "monstrosity", "CR 6 flying monstrosity with Ram prone pressure, Bite/Claw attacks, and Fire Breath."],
    ["chuul", "Chuul", "aberration", "CR 4 amphibious aberration with Poison immunity, Sense Magic, Pincer grapple, and Paralyzing Tentacles."],
    ["clay-golem", "Clay Golem", "construct", "CR 9 construct with Acid Absorption, Berserk, Magic Resistance, Acid Slam, and Hasten."],
    ["cloaker", "Cloaker", "aberration", "CR 8 flying aberration with Attach, Tail, Moan fear, and Phantasms."],
    ["cloud-giant", "Cloud Giant", "giant", "CR 9 Huge giant with Thunderous Mace, Thundercloud Incapacitated pressure, Spellcasting, and Misty Step."],
    ["commoner", "Commoner", "humanoid", "CR 0 humanoid with Training and Club pressure."],
    ["swarm-of-crawling-claws", "Swarm of Crawling Claws", "undead", "CR 3 undead swarm with broad condition immunities, Swarm movement, and Grasping Hands prone pressure."],
    ["cultist", "Cultist", "humanoid", "CR 1/8 humanoid with Deception/Religion skills and Ritual Sickle necrotic pressure."],
    ["cultist-fanatic", "Cultist Fanatic", "humanoid", "CR 2 humanoid caster with Pact Blade, Spellcasting, and Spiritual Weapon."],
    ["constrictor-snake", "Constrictor Snake", "beast", "CR 1/4 swimming beast with Blindsight, Bite, and grappling Constrict pressure."],
    ["crab", "Crab", "beast", "CR 0 amphibious beast with Blindsight, Stealth, and Claw pressure."],
    ["crocodile", "Crocodile", "beast", "CR 1/2 swimming ambusher with Hold Breath and restraining Bite pressure."],
    ["darkmantle", "Darkmantle", "aberration", "CR 1/2 flying aberration with Blindsight, attaching Crush, and Darkness Aura metadata."],
    ["death-dog", "Death Dog", "monstrosity", "CR 1 two-headed monstrosity with condition immunities and maximum-HP-reducing poisoned Bite metadata."],
    ["djinni", "Djinni", "elemental", "CR 11 genie with Lightning/Thunder immunity, Storm Blade/Bolt, Create Whirlwind, Spellcasting, and Wishes."],
    ["doppelganger", "Doppelganger", "monstrosity", "CR 3 shapeshifting infiltrator with Slam, Read Thoughts, Unsettling Visage, and Shape-Shift metadata."],
    ["dragon-turtle", "Dragon Turtle", "dragon", "CR 17 Gargantuan amphibious dragon with Fire resistance, Bite, Tail prone pressure, and Steam Breath."],
    ["drider", "Drider", "monstrosity", "CR 6 climbing monstrosity with Spider Climb, Web Walker, Foreleg, Poison Burst, and Spider Queen magic."],
    ["druid", "Druid", "humanoid", "CR 2 nature spellcaster with Vine Staff, Verdant Wisp, and Wisdom spellcasting metadata."],
    ["dryad", "Dryad", "fey", "CR 1 fey with Magic Resistance, Vine Lash, Thorn Burst, Charm Monster spellcasting, and Tree Stride."],
    ["efreeti", "Efreeti", "elemental", "CR 11 fire genie with Magic Resistance, Wishes, Heated Blade, Hurl Flame, and spellcasting metadata."],
    ["ettercap", "Ettercap", "monstrosity", "CR 2 climbing monstrosity with Spider Climb, Web Walker, poisoned Bite, Claw, Web Strand restraint, and Reel bonus action."],
    ["ettin", "Ettin", "giant", "CR 4 Large giant with dual-weapon multiattack, prone Battleaxe pressure, and Morningstar attack-disadvantage rider."],
    ["flesh-golem", "Flesh Golem", "construct", "CR 5 construct with Fire aversion, Berserk, Lightning absorption, Magic Resistance, and two lightning Slam attacks."],
    ["frost-giant", "Frost Giant", "giant", "CR 8 Huge giant with Cold immunity, Frost Axe, Great Bow speed reduction, and War Cry support."],
    ["fire-giant", "Fire Giant", "giant", "CR 9 Huge giant with Fire immunity, Flame Sword, and Hammer Throw push pressure."],
    ["shrieker-fungus", "Shrieker Fungus", "plant", "CR 0 plant sentinel with Blindsight and reactive Shriek alert metadata."],
    ["violet-fungus", "Violet Fungus", "plant", "CR 1/4 plant with Blindsight, condition immunities, and Rotting Touch necrotic pressure."],
    ["gargoyle", "Gargoyle", "elemental", "CR 2 flying elemental with Flyby, Poison immunity, and Claw multiattack."],
    ["deer", "Deer", "beast", "CR 0 fast beast with Agile movement and Ram pressure."],
    ["draft-horse", "Draft Horse", "beast", "CR 1/4 Large beast mount with Hooves pressure."],
    ["eagle", "Eagle", "beast", "CR 0 flying beast scout with keen Perception and Talons pressure."],
    ["elephant", "Elephant", "beast", "CR 4 Huge beast with Gore multiattack and Trample bonus-action pressure."],
    ["elk", "Elk", "beast", "CR 1/4 fast Large beast with charging Ram prone pressure."],
    ["flying-snake", "Flying Snake", "monstrosity", "CR 1/8 flying/swimming monstrosity with Flyby and poison Bite pressure."],
    ["frog", "Frog", "beast", "CR 0 tiny amphibious beast scout with stealth, Standing Leap, and Bite pressure."],
    ["giant-badger", "Giant Badger", "beast", "CR 1/4 burrowing beast with Poison resistance, keen Perception, and Bite pressure."],
    ["giant-bat", "Giant Bat", "beast", "CR 1/4 flying Large beast with long-range Blindsight and Bite pressure."],
    ["giant-boar", "Giant Boar", "beast", "CR 2 charging Large beast with Bloodied Fury and prone Gore burst pressure."],
    ["giant-centipede", "Giant Centipede", "beast", "CR 1/4 climbing beast with Blindsight and Poisoned Bite pressure."],
    ["giant-constrictor-snake", "Giant Constrictor Snake", "beast", "CR 2 Huge swimming constrictor with reach Bite and Grappled Constrict control."],
    ["giant-crab", "Giant Crab", "beast", "CR 1/8 amphibious grappler with Blindsight and Claw control."],
    ["giant-crocodile", "Giant Crocodile", "beast", "CR 5 Huge swimming ambusher with Bite restraint and Tail prone pressure."],
    ["giant-elk", "Giant Elk", "celestial", "CR 2 Huge celestial charger with long-reach radiant Ram prone pressure."],
    ["giant-fire-beetle", "Giant Fire Beetle", "beast", "CR 0 climbing beast with Blindsight, Illumination, and Fire Bite pressure."],
    ["giant-frog", "Giant Frog", "beast", "CR 1/4 amphibious ambusher with grapple Bite and Swallow control."],
    ["giant-goat", "Giant Goat", "beast", "CR 1/2 climbing beast charger with darkvision and prone Ram pressure."],
    ["giant-hyena", "Giant Hyena", "beast", "CR 1 Large pack predator with darkvision, Bite pressure, and Rampage bonus action."],
    ["giant-lizard", "Giant Lizard", "beast", "CR 1/4 climbing beast with Spider Climb and Bite pressure."],
    ["giant-octopus", "Giant Octopus", "beast", "CR 1 underwater grappler with restrained Tentacles and Ink Cloud reaction."],
    ["giant-owl", "Giant Owl", "celestial", "CR 1/4 flying celestial scout with Flyby, high Perception, Talons, and utility spellcasting."],
    ["giant-scorpion", "Giant Scorpion", "beast", "CR 3 Large beast with Claw grapples, Blindsight, and poison Sting pressure."],
    ["giant-seahorse", "Giant Seahorse", "beast", "CR 1/2 aquatic beast with Water Breathing, Ram, and Bubble Dash mobility."],
    ["giant-shark", "Giant Shark", "beast", "CR 5 Huge aquatic predator with Blindsight, Water Breathing, and two Bite attacks."],
    ["giant-toad", "Giant Toad", "beast", "CR 1 amphibious beast with grapple Bite and Swallow restraint pressure."],
    ["giant-venomous-snake", "Giant Venomous Snake", "beast", "CR 1/4 swimming snake with Blindsight, Perception, and poison Bite."],
    ["giant-vulture", "Giant Vulture", "monstrosity", "CR 1 flying monstrosity with darkvision, Pack Tactics, Necrotic Resistance, and poisoned Gouge."],
    ["giant-wasp", "Giant Wasp", "beast", "CR 1/2 flying beast with Flyby and poison Sting pressure."],
    ["giant-weasel", "Giant Weasel", "beast", "CR 1/8 climbing scout beast with darkvision, Acrobatics, Perception, Stealth, and Bite."],
    ["giant-wolf-spider", "Giant Wolf Spider", "beast", "CR 1/4 climbing spider with Blindsight, darkvision, Spider Climb, Stealth, and poison Bite."],
    ["goat", "Goat", "beast", "CR 0 climbing beast with Perception and charging Ram pressure."],
    ["hawk", "Hawk", "beast", "CR 0 flying beast with keen Perception and Talons pressure."],
    ["jackal", "Jackal", "beast", "CR 0 darkvision beast with Perception, Stealth, and Bite pressure."],
    ["killer-whale", "Killer Whale", "beast", "CR 3 Huge swimming beast with Blindsight, Hold Breath, Stealth, and heavy Bite pressure."],
    ["lion", "Lion", "beast", "CR 1 Large pack predator with Rend multiattack and Roar fear control."],
    ["lizard", "Lizard", "beast", "CR 0 climbing Tiny beast with Spider Climb and Bite pressure."],
    ["ghost", "Ghost", "undead", "CR 4 incorporeal undead with broad resistances, Withering Touch, Etherealness, Horrific Visage, and Possession."],
    ["gibbering-mouther", "Gibbering Mouther", "aberration", "CR 2 aberration with Aberrant Ground, Gibbering control, Bite, and Blinding Spittle."],
    ["glabrezu", "Glabrezu", "fiend", "CR 9 demon with Legendary Resistance, Magic Resistance, Pincer grapples, Pummel, and spellcasting."],
    ["gladiator", "Gladiator", "humanoid", "CR 5 martial humanoid with three Spear attacks, Shield Bash prone pressure, and Parry."],
    ["gnoll-warrior", "Gnoll Warrior", "fiend", "CR 1/2 fiendish warrior with darkvision, Rend and Bone Bow."],
    ["gold-dragon-wyrmling", "Gold Dragon Wyrmling", "dragon", "Medium CR 3 amphibious metallic dragon with Fire immunity, two Rends and two breath options."],
    ["young-gold-dragon", "Young Gold Dragon", "dragon", "Large CR 10 amphibious metallic dragon with Fire immunity, Rend multiattack, and Fire Breath."],
    ["adult-gold-dragon", "Adult Gold Dragon", "dragon", "Huge CR 17 metallic dragon with Legendary Resistance, Fire Breath, Weakening Breath, Spellcasting, and legendary action metadata."],
    ["ancient-gold-dragon", "Ancient Gold Dragon", "dragon", "Gargantuan CR 24 metallic dragon with apex Fire Breath, Weakening Breath, Spellcasting, and legendary action metadata."],
    ["gorgon", "Gorgon", "construct", "CR 5 construct with high AC, Gore prone pressure, Petrifying Breath, and Trample."],
    ["gray-ooze", "Gray Ooze", "ooze", "CR 1/2 corrosive ooze with Blindsight, Amorphous movement, resistances, immunities, and acid Pseudopod."],
    ["green-hag", "Green Hag", "fey", "CR 3 amphibious Fey with Coven Magic, Mimicry, poison Claws, and utility spellcasting."],
    ["grick", "Grick", "aberration", "CR 2 climbing aberration with Beak and grappling Tentacles."],
    ["griffon", "Griffon", "monstrosity", "CR 2 flying monstrosity with high Perception and grappling Rend attacks."],
    ["grimlock", "Grimlock", "aberration", "CR 1/4 climbing aberration with Blindsight, strong skills, and psychic Bone Cudgel damage."],
    ["guardian-naga", "Guardian Naga", "celestial", "CR 10 celestial with restoration, poison and condition immunities, Bite, Poisonous Spittle, and spellcasting."],
    ["half-dragon", "Half-Dragon", "dragon", "CR 5 dragon with chosen Draconic Origin resistance, Claws, Dragon's Breath, and Leap."],
    ["harpy", "Harpy", "monstrosity", "CR 1 flying monstrosity with Claw and Luring Song charm control."],
    ["hell-hound", "Hell Hound", "fiend", "CR 3 fiend with Pack Tactics, Fire immunity, two Rends and two breath options."],
    ["hezrou", "Hezrou", "fiend", "CR 8 demon with Demonic Restoration, Magic Resistance, Stench, poison Rend, and Leap."],
    ["hill-giant", "Hill Giant", "giant", "CR 5 Huge giant with Tree Club prone pressure and Trash Lob poison metadata."],
    ["hippogriff", "Hippogriff", "monstrosity", "CR 1 flying monstrosity with Flyby and Rend multiattack."],
    ["hippopotamus", "Hippopotamus", "beast", "CR 4 Large swimming beast with Hold Breath and heavy Bite multiattack."],
    ["hobgoblin-warrior", "Hobgoblin Warrior", "fey", "CR 1/2 armored goblinoid with Pack Tactics, Longsword, and poisoned Longbow."],
    ["homunculus", "Homunculus", "construct", "CR 0 Tiny construct familiar with Telepathic Bond and poison-sleep Bite metadata."],
    ["hunter-shark", "Hunter Shark", "beast", "CR 2 aquatic predator with Blindsight, Water Breathing, and wounded-target Bite advantage."],
    ["hyena", "Hyena", "beast", "CR 0 fast pack beast with Pack Tactics and Bite pressure."],
    ["ice-mephit", "Ice Mephit", "elemental", "CR 1/2 elemental with Fire vulnerability, Cold immunity, Death Burst, Fog Cloud, and Frost Breath."],
    ["magma-mephit", "Magma Mephit", "elemental", "CR 1/2 elemental with Cold vulnerability, Fire immunity, Death Burst, Claw, and Fire Breath."],
    ["steam-mephit", "Steam Mephit", "elemental", "CR 1/4 elemental with Blurred Form, Death Burst, Claw, and slowing Steam Breath."],
    ["merfolk-skirmisher", "Merfolk Skirmisher", "elemental", "CR 1/8 amphibious skirmisher with Ocean Spear cold damage and speed reduction metadata."],
    ["merrow", "Merrow", "monstrosity", "CR 2 aquatic monstrosity with Amphibious, poisoned Bite, Claw, and Harpoon pull metadata."],
    ["mimic", "Mimic", "monstrosity", "CR 2 ambush monstrosity with Adhesive, Shape-Shift, acid Bite, and Pseudopod grapple metadata."],
    ["nalfeshnee", "Nalfeshnee", "fiend", "CR 13 demon with Demonic Restoration, Magic Resistance, Rend, Horror Nimbus, Teleport, and Pursuit metadata."],
    ["night-hag", "Night Hag", "fiend", "CR 5 fiend with Magic Resistance, Soul Bag, Claw, Nightmare Haunting, Spellcasting, and Shape-Shift."],
    ["nightmare", "Nightmare", "fiend", "CR 3 fiendish mount with Fire immunity, Hooves fire damage, and Ethereal Stride."],
    ["noble", "Noble", "humanoid", "CR 1/8 social humanoid with Rapier, Parry, and Deception/Insight/Persuasion expertise."],
    ["ochre-jelly", "Ochre Jelly", "ooze", "CR 2 ooze with Amorphous, Spider Climb, Acid Pseudopod, and Split reaction metadata."],
    ["oni", "Oni", "fiend", "CR 7 regenerating fiend with Claw necrotic damage, Nightmare Ray fear, Spellcasting, Shape-Shift, and Invisibility."],
    ["otyugh", "Otyugh", "aberration", "CR 5 aberration with Bite disease/poison metadata, Tentacle grapples, and Tentacle Slam stun."],
    ["pegasus", "Pegasus", "celestial", "CR 2 celestial mount with high-speed flight, Perception, and radiant Hooves."],
    ["phase-spider", "Phase Spider", "monstrosity", "CR 3 ethereal monstrosity with Spider Climb, poisonous Bite paralysis metadata, and Ethereal Jaunt."],
    ["pirate", "Pirate", "humanoid", "CR 1 humanoid with Dagger multiattack and Enthralling Panache charm metadata."],
    ["pirate-captain", "Pirate Captain", "humanoid", "CR 6 humanoid leader with Rapier/Pistol multiattack, Captain's Charm, and Riposte."],
    ["planetar", "Planetar", "celestial", "CR 16 angel with Radiant Sword, Holy Burst, Spellcasting, Divine Aid, and Exalted Restoration metadata."],
    ["plesiosaurus", "Plesiosaurus", "beast", "CR 2 aquatic dinosaur with Hold Breath, swim speed, stealth, and long-reach Bite."],
    ["priest", "Priest", "humanoid", "CR 2 cleric with Mace/Radiant Flame multiattack, Spellcasting, and Divine Aid support metadata."],
    ["pseudodragon", "Pseudodragon", "dragon", "CR 1/4 tiny dragon familiar with Magic Resistance, Bite, and Sting poison/unconsciousness metadata."],
    ["rat", "Rat", "beast", "CR 0 climbing beast with Darkvision, Agile movement, Perception, and Bite."],
    ["raven", "Raven", "beast", "CR 0 flying beast with Mimicry, Perception, and Beak."],
    ["swarm-of-bats", "Swarm of Bats", "beast", "CR 1/4 Large swarm with Blindsight, swarm immunities/resistances, and Bloodied Bites scaling."],
    ["swarm-of-insects", "Swarm of Insects", "beast", "CR 1/2 swarm with Blindsight, Spider Climb, swarm immunities/resistances, and Bloodied poison Bites scaling."],
    ["swarm-of-piranhas", "Swarm of Piranhas", "beast", "CR 1 aquatic swarm with Water Breathing, swarm immunities/resistances, and wounded-target Bites pressure."],
    ["swarm-of-rats", "Swarm of Rats", "beast", "CR 1/4 climbing swarm with darkvision, swarm immunities/resistances, and Bloodied Bites scaling."],
    ["swarm-of-ravens", "Swarm of Ravens", "beast", "CR 1/4 flying swarm with Perception, swarm immunities/resistances, and Bloodied Beaks scaling."],
    ["swarm-of-venomous-snakes", "Swarm of Venomous Snakes", "beast", "CR 2 swimming swarm with Blindsight, swarm immunities/resistances, and venomous Bloodied Bites scaling."],
    ["reef-shark", "Reef Shark", "beast", "CR 1/2 aquatic pack hunter with Blindsight, Pack Tactics, Water Breathing, and Bite."],
    ["rhinoceros", "Rhinoceros", "beast", "CR 2 charger with Gore and Prone charge metadata."],
    ["riding-horse", "Riding Horse", "beast", "CR 1/4 fast mount with Hooves pressure."],
    ["roc", "Roc", "monstrosity", "CR 11 Gargantuan flying monstrosity with Beak, Talons grapple/restrain pressure, and Swoop."],
    ["roper", "Roper", "aberration", "CR 5 aberration with Spider Climb, Tentacle grapple/poison pressure, Reel, and Bite."],
    ["saber-toothed-tiger", "Saber-Toothed Tiger", "beast", "CR 2 Large predator with Running Leap, Rend multiattack, and Nimble Escape."],
    ["scorpion", "Scorpion", "beast", "CR 0 tiny beast with Blindsight and poison Sting."],
    ["seahorse", "Seahorse", "beast", "CR 0 underwater beast with Water Breathing, stealth, and Bubble Dash mobility."],
    ["spider", "Spider", "beast", "CR 0 Tiny spider with darkvision, Spider Climb, Web Walker, Stealth, and poison Bite."],
    ["tiger", "Tiger", "beast", "CR 1 Large stealth predator with Rend prone pressure and Nimble Escape."],
    ["triceratops", "Triceratops", "beast", "CR 5 Huge dinosaur with Gore multiattack and charge-based prone pressure."],
    ["tyrannosaurus-rex", "Tyrannosaurus Rex", "beast", "CR 8 Huge dinosaur with Bite grapple/restrain pressure and Tail prone pressure."],
    ["venomous-snake", "Venomous Snake", "beast", "CR 1/8 Tiny swimming snake with Blindsight and poison Bite."],
    ["vulture", "Vulture", "beast", "CR 0 flying scavenger with Pack Tactics, Perception, and Beak."],
    ["warhorse", "Warhorse", "beast", "CR 1/2 fast mount with charge-based Hooves prone pressure."],
    ["weasel", "Weasel", "beast", "CR 0 climbing scout beast with darkvision, Acrobatics, Perception, Stealth, and Bite."],
    ["wight", "Wight", "undead", "CR 3 undead with Necrotic Sword/Bow, Life Drain max-HP reduction, and Sunlight Sensitivity."],
    ["will-o-wisp", "Will-o'-Wisp", "undead", "CR 2 incorporeal undead light with Shock, Consume Life, Vanish, and broad resistances."],
    ["winter-wolf", "Winter Wolf", "monstrosity", "CR 3 cold-immune pack predator with Bite prone pressure and Cold Breath."],
    ["worg", "Worg", "fey", "CR 1/2 fey predator with darkvision, Perception, and Bite advantage setup."],
    ["ogre-zombie", "Ogre Zombie", "undead", "CR 2 Large undead brute with Undead Fortitude and Slam."],
    ["scout", "Scout", "humanoid", "CR 1/2 humanoid scout with Nature/Perception/Stealth/Survival skills, Shortsword, and Longbow."],
    ["sea-hag", "Sea Hag", "fey", "CR 2 amphibious fey with Vile Appearance fear, Death Glare, Coven Magic, and Illusory Appearance."],
    ["bandit", "Bandit", "skirmisher", "Low-CR humanoid threat for urban, roadside, and pirate encounters."],
    ["guard", "Guard", "sentinel", "Low-CR armored humanoid sentry with spear and shield."],
    ["giant-rat", "Giant Rat", "beast", "Low-CR pack-tactics beast for sewers, cellars, and swarm-adjacent encounters."],
    ["goblin-warrior", "Goblin Warrior", "skirmisher", "Low-level goblinoid attacker with stealth and bonus-action escape pressure."],
    ["goblin-minion", "Goblin Minion", "minion", "Backward-compatible goblin threat alias for existing encounter drafts.", "goblin-warrior"],
    ["skeleton", "Skeleton", "undead", "Low-CR undead archer or melee guard with Bludgeoning vulnerability."],
    ["zombie", "Zombie", "undead", "Slow low-CR undead threat with Undead Fortitude."],
    ["ghoul", "Ghoul", "undead", "CR 1 undead pack threat with Bite multiattack and paralyzing Claw pressure."],
    ["ghast", "Ghast", "undead", "CR 2 undead with Necrotic resistance, Stench poison pressure, and paralyzing Claw attacks."],
    ["specter", "Specter", "undead", "CR 1 incorporeal undead with resistances, hovering movement, and Life Drain HP-maximum pressure."],
    ["sphinx-of-wonder", "Sphinx of Wonder", "celestial", "CR 1 tiny celestial with Magic Resistance, radiant Rend, and Burst of Ingenuity reaction support."],
    ["sphinx-of-lore", "Sphinx of Lore", "celestial", "CR 11 legendary celestial with Claw multiattack, Mind-Rending Roar, Spellcasting, and legendary action metadata."],
    ["sphinx-of-valor", "Sphinx of Valor", "celestial", "CR 17 legendary celestial with Claws, sequenced Roar control, Spellcasting, and legendary action metadata."],
    ["wraith", "Wraith", "undead", "CR 5 incorporeal undead with Life Drain HP-maximum pressure and Create Specter escalation."],
    ["air-elemental", "Air Elemental", "elemental", "CR 5 elemental with Air Form, Thunderous Slam, and Whirlwind save/prone control."],
    ["earth-elemental", "Earth Elemental", "elemental", "CR 5 elemental with Earth Glide, Siege Monster, Slam, and Prone Rock Launch."],
    ["fire-elemental", "Fire Elemental", "elemental", "CR 5 elemental with Fire Aura, Fire Form, Burn attacks, and Water Susceptibility."],
    ["water-elemental", "Water Elemental", "elemental", "CR 5 elemental with Water Form, Slam prone pressure, and Whelm grapple control."],
    ["basilisk", "Basilisk", "monstrosity", "CR 3 monstrosity with Poison Bite and rechargeable Petrifying Gaze restraint/petrification control."],
    ["cockatrice", "Cockatrice", "monstrosity", "CR 1/2 flying monstrosity with Petrifying Bite and 24-hour petrification pressure."],
    ["manticore", "Manticore", "monstrosity", "CR 3 flying monstrosity with three-attack Rend or Tail Spike pressure."],
    ["minotaur-of-baphomet", "Minotaur of Baphomet", "monstrosity", "CR 3 Abyssal monstrosity with necrotic glaive and charging Gore prone pressure."],
    ["rust-monster", "Rust Monster", "monstrosity", "CR 1/2 monstrosity with Bite damage and Antennae metal-corrosion pressure."],
    ["sahuagin-warrior", "Sahuagin Warrior", "fiend", "CR 1/2 aquatic warrior with Blood Frenzy, Claw attacks, and Aquatic Charge repositioning."],
    ["salamander", "Salamander", "elemental", "CR 5 fire elemental with Flame Spear, Fire Aura, and Constrict grapple/restrain pressure."],
    ["satyr", "Satyr", "fey", "CR 1/2 fey with Magic Resistance, Hooves push pressure, and Mockery psychic saves."],
    ["shadow", "Shadow", "undead", "CR 1/2 undead with Radiant vulnerability, Amorphous movement, Shadow Stealth, and Strength-draining Swipe."],
    ["shambling-mound", "Shambling Mound", "plant", "CR 5 plant with Lightning Absorption, Charged Tendril pulls, and Engulf restraint pressure."],
    ["shield-guardian", "Shield Guardian", "construct", "CR 7 construct bound defender with Fist force damage, Regeneration, Spell Storing, and Protection reactions."],
    ["brass-dragon-wyrmling", "Brass Dragon Wyrmling", "dragon", "Medium CR 1 metallic dragon with Fire immunity, Rend, Fire Breath, and Sleep Breath metadata."],
    ["young-brass-dragon", "Young Brass Dragon", "dragon", "Large CR 6 metallic dragon with burrow mobility, Fire Breath, and Sleep Breath metadata."],
    ["adult-brass-dragon", "Adult Brass Dragon", "dragon", "Huge CR 13 metallic dragon with Legendary Resistance, Fire Breath, Sleep Breath, Spellcasting, and legendary action metadata."],
    ["ancient-brass-dragon", "Ancient Brass Dragon", "dragon", "Gargantuan CR 20 metallic dragon with apex Fire Breath, Sleep Breath, Spellcasting, and legendary action metadata."],
    ["bronze-dragon-wyrmling", "Bronze Dragon Wyrmling", "dragon", "Medium CR 2 amphibious metallic dragon with Lightning immunity, Rend, Lightning Breath, and Repulsion Breath metadata."],
    ["young-bronze-dragon", "Young Bronze Dragon", "dragon", "Large CR 8 amphibious metallic dragon with swim mobility, Lightning Breath, and Repulsion Breath metadata."],
    ["adult-bronze-dragon", "Adult Bronze Dragon", "dragon", "Huge CR 15 amphibious metallic dragon with Legendary Resistance, Lightning Breath, Repulsion Breath, Spellcasting, and legendary action metadata."],
    ["ancient-bronze-dragon", "Ancient Bronze Dragon", "dragon", "Gargantuan CR 22 amphibious metallic dragon with apex Lightning Breath, Repulsion Breath, Spellcasting, and legendary action metadata."],
    ["copper-dragon-wyrmling", "Copper Dragon Wyrmling", "dragon", "Medium CR 1 metallic dragon with climb mobility, Acid immunity, Acid Breath, and Slowing Breath metadata."],
    ["young-copper-dragon", "Young Copper Dragon", "dragon", "Large CR 7 metallic dragon with Deception, climb mobility, Acid Breath, and Slowing Breath metadata."],
    ["adult-copper-dragon", "Adult Copper Dragon", "dragon", "Huge CR 14 metallic dragon with Legendary Resistance, Acid Breath, Slowing Breath, Spellcasting, and legendary action metadata."],
    ["ancient-copper-dragon", "Ancient Copper Dragon", "dragon", "Gargantuan CR 21 metallic dragon with apex Acid Breath, Slowing Breath, Spellcasting, and legendary action metadata."],
    ["silver-dragon-wyrmling", "Silver Dragon Wyrmling", "dragon", "Medium CR 2 metallic dragon with Cold immunity, Rend, Cold Breath, and Paralyzing Breath metadata."],
    ["young-silver-dragon", "Young Silver Dragon", "dragon", "Large CR 9 metallic dragon with Cold immunity, Rend multiattack, Cold Breath, and Paralyzing Breath metadata."],
    ["adult-silver-dragon", "Adult Silver Dragon", "dragon", "Huge CR 16 metallic dragon with Legendary Resistance, Cold Breath, Paralyzing Breath, Spellcasting, and legendary action metadata."],
    ["ancient-silver-dragon", "Ancient Silver Dragon", "dragon", "Gargantuan CR 23 metallic dragon with apex Cold Breath, Paralyzing Breath, Spellcasting, and legendary action metadata."],
    ["solar", "Solar", "celestial", "CR 21 angel with Flying Sword, Slaying Bow, Spellcasting, Divine Aid, and legendary action metadata."],
    ["sprite", "Sprite", "fey", "CR 1/4 flying fey scout with Enchanting Bow, Heart Sight, and Invisibility utility."],
    ["stone-giant", "Stone Giant", "giant", "CR 7 giant with Stone Club, Boulder prone pressure, and Deflect Missile reaction metadata."],
    ["stone-golem", "Stone Golem", "construct", "CR 10 construct with Immutable Form, Magic Resistance, Slam/Force Bolt attacks, and rechargeable Slow."],
    ["storm-giant", "Storm Giant", "giant", "CR 13 giant with Storm Sword, Thunderbolt Blinded/Deafened pressure, Lightning Storm, and spellcasting."],
    ["succubus", "Succubus", "fiend", "CR 4 fiend with Fiendish Touch, Dominate Person Charm, Draining Kiss HP-maximum pressure, and Shape-Shift."],
    ["balor", "Balor", "fiend", "CR 19 demon with Fire Aura, Death Throes, Flame Whip pull/prone pressure, Lightning Blade reaction denial, and Teleport."],
    ["dretch", "Dretch", "fiend", "CR 1/4 demon with demonic resistances, Rend, and Fetid Cloud poison action denial."],
    ["quasit", "Quasit", "fiend", "CR 1 demon familiar with Magic Resistance, Rend poison, Invisibility, Scare, and Shape-Shift."],
    ["vrock", "Vrock", "fiend", "CR 6 demon with Demonic Restoration, Magic Resistance, Shred, Spores, and Stunning Screech."],
    ["lemure", "Lemure", "fiend", "CR 0 devil with Hellish Restoration, devil immunities, and Vile Slime poison damage."],
    ["imp", "Imp", "fiend", "CR 1 devil familiar with Magic Resistance, Sting poison damage, Invisibility, and Shape-Shift metadata."],
    ["incubus", "Incubus", "fiend", "CR 4 fiend with Restless Touch curse pressure, Spellcasting, and Nightmare psychic control."],
    ["invisible-stalker", "Invisible Stalker", "elemental", "CR 6 invisible elemental with Air Form, Wind Swipe, and Vortex grapple pressure."],
    ["iron-golem", "Iron Golem", "construct", "CR 16 construct with Fire Absorption, Magic Resistance, Bladed Arm, Fiery Bolt, and Poison Breath."],
    ["bearded-devil", "Bearded Devil", "fiend", "CR 3 devil with Magic Resistance, Beard poison healing denial, and Infernal Glaive wound metadata."],
    ["barbed-devil", "Barbed Devil", "fiend", "CR 5 devil with Barbed Hide, Magic Resistance, Claws grapple pressure, Tail, and Hurl Flame."],
    ["bone-devil", "Bone Devil", "fiend", "CR 9 devil with Magic Resistance, Diabolical Restoration, Claw, and Infernal Sting poison healing denial."],
    ["chain-devil", "Chain Devil", "fiend", "CR 8 devil with Magic Resistance, Chain restraint pressure, Conjure Infernal Chain, and Unnerving Gaze."],
    ["horned-devil", "Horned Devil", "fiend", "CR 11 devil with Magic Resistance, Searing Fork, Hurl Flame, and Infernal Tail wound metadata."],
    ["ice-devil", "Ice Devil", "fiend", "CR 14 devil with Magic Resistance, Ice Spear slowing pressure, Tail, and Ice Wall control."],
    ["erinyes", "Erinyes", "fiend", "CR 12 devil with Magic Resistance, Withering Sword, Entangling Rope restraint, and Parry reaction metadata."],
    ["werebear", "Werebear", "lycanthrope", "CR 5 lycanthrope with Bite curse save metadata, Handaxe/Rend attacks, and Shape-Shift."],
    ["wereboar", "Wereboar", "lycanthrope", "CR 4 lycanthrope with Gore curse save metadata, Tusk prone charge pressure, and Shape-Shift."],
    ["wererat", "Wererat", "lycanthrope", "CR 2 lycanthrope with Bite curse save metadata, Scratch/Hand Crossbow attacks, and Shape-Shift."],
    ["weretiger", "Weretiger", "lycanthrope", "CR 4 lycanthrope with Bite curse save metadata, Prowl repositioning, and Shape-Shift."],
    ["werewolf", "Werewolf", "lycanthrope", "CR 3 lycanthrope with Pack Tactics, Bite curse save metadata, Longbow pressure, and Shape-Shift."],
    ["xorn", "Xorn", "elemental", "CR 5 elemental with Earth Glide, Treasure Sense, Bite/Claw multiattack, and burrowing Charge repositioning."],
    ["wolf", "Wolf", "beast", "Pack-tactics beast threat for wilderness encounters."],
    ["black-bear", "Black Bear", "beast", "CR 1/2 climbing and swimming bear with repeated Rend attacks."],
    ["dire-wolf", "Dire Wolf", "beast", "Large pack hunter with stronger bite and prone rider."],
    ["brown-bear", "Brown Bear", "beast", "Large CR 1 beast with Bite and Claw multiattack."],
    ["giant-spider", "Giant Spider", "beast", "Large web-walking predator with poison bite and restraining web."],
    ["gelatinous-cube", "Gelatinous Cube", "ooze", "Large CR 2 transparent ooze with Pseudopod acid damage and Engulf restraint pressure."],
    ["giant-eagle", "Giant Eagle", "celestial", "Large flying celestial threat with radiant Rend attacks."],
    ["couatl", "Couatl", "celestial", "CR 4 celestial with Shielded Mind, Bite poison, Constrict restraint, Spellcasting, and Divine Aid support."],
    ["deva", "Deva", "celestial", "CR 10 angel with Exalted Restoration, Magic Resistance, Holy Mace radiant damage, Spellcasting, and Divine Aid support."],
    ["spy", "Spy", "infiltrator", "Stealthy humanoid with poisoned blade, hand crossbow, and Cunning Action."],
    ["tough", "Tough", "brute", "Durable low-level humanoid threat that benefits from allies nearby."],
    ["ogre", "Ogre", "giant", "Large CR 2 giant with heavy melee and javelin pressure."],
    ["bandit-captain", "Bandit Captain", "leader", "CR 2 humanoid leader with Scimitar, Pistol, and Parry."],
    ["goblin-boss", "Goblin Boss", "leader", "Command threat for low-level SRD encounters with multiattack and ally redirection."],
    ["hobgoblin-captain", "Hobgoblin Captain", "captain", "Disciplined martial SRD threat for organized goblinoid forces."],
    ["knight", "Knight", "knight", "Armored CR 3 martial threat with radiant weapon damage and Parry."],
    ["kobold-warrior", "Kobold Warrior", "dragon", "Small CR 1/8 dragon skirmisher with Pack Tactics, Sunlight Sensitivity, and Dagger attacks."],
    ["kraken", "Kraken", "monstrosity", "Gargantuan CR 23 titan with Tentacle grapples, Fling, Lightning Strike, Swallow, and legendary action metadata."],
    ["lamia", "Lamia", "fiend", "Large CR 4 fiend with Claw psychic damage, Corrupting Touch, Spellcasting, and Leap."],
    ["mage", "Mage", "humanoid", "Medium or Small CR 6 wizard with Arcane Burst multiattack and Intelligence spellcasting."],
    ["mammoth", "Mammoth", "beast", "Huge CR 6 beast with Gore multiattack, charge-prone pressure, and Trample bonus action."],
    ["mastiff", "Mastiff", "beast", "Medium CR 1/8 beast with darkvision, keen Perception, and prone Bite pressure."],
    ["mule", "Mule", "beast", "Medium CR 1/8 beast of burden with Hooves pressure."],
    ["octopus", "Octopus", "beast", "Small CR 0 aquatic beast with Compression, Water Breathing, Tentacles, and Ink Cloud reaction metadata."],
    ["owl", "Owl", "beast", "Tiny CR 0 flying beast scout with Flyby, darkvision, keen Perception, Stealth, and Talons."],
    ["panther", "Panther", "beast", "Medium CR 1/4 climbing beast with Perception, Stealth, Rend, and Nimble Escape."],
    ["piranha", "Piranha", "beast", "Tiny CR 0 aquatic beast with Water Breathing and wounded-target Bite pressure."],
    ["polar-bear", "Polar Bear", "beast", "Large CR 2 swimming beast with Cold Resistance, Perception, Stealth, and repeated Rend attacks."],
    ["pony", "Pony", "beast", "Medium CR 1/8 beast mount with Hooves pressure."],
    ["pteranodon", "Pteranodon", "beast", "Medium CR 1/4 flying dinosaur with Flyby, Perception, and Bite pressure."],
    ["warrior-veteran", "Warrior Veteran", "veteran", "Martial CR 3 humanoid with Greatsword, Heavy Crossbow, and Parry."],
    ["owlbear", "Owlbear", "monstrosity", "Large CR 3 wilderness monster with two Rend attacks."],
    ["mummy", "Mummy", "undead", "CR 3 undead with Rotting Fist curse pressure and Dreadful Glare fear control."],
    ["guard-captain", "Guard Captain", "captain", "Armored CR 4 humanoid commander with Longsword and Javelin multiattack."],
    ["red-dragon-wyrmling", "Red Dragon Wyrmling", "dragon", "Young chromatic dragon threat with Rend and Fire Breath."],
    ["tough-boss", "Tough Boss", "boss", "Durable SRD boss threat for a resource-spending fight."],
    ["troll", "Troll", "giant", "Regenerating CR 5 giant with multiattack and Acid/Fire counterplay."],
    ["giant-ape", "Giant Ape", "beast", "Huge CR 7 beast with Fist multiattack, Boulder Toss, and Leap."],
    ["remorhaz", "Remorhaz", "monstrosity", "Huge CR 11 monstrosity with Heat Aura, grappling Bite pressure, and Swallow damage."],
    ["purple-worm", "Purple Worm", "monstrosity", "Gargantuan CR 15 monstrosity with Tunneler, Bite grapple pressure, Poison Stinger, and Swallow damage."],
    ["mummy-lord", "Mummy Lord", "undead", "CR 15 legendary undead cleric with Rotting Fist, Channel Negative Energy, Dreadful Glare, and lair-ready resistance metadata."],
    ["lich", "Lich", "undead", "CR 21 legendary undead wizard with Paralyzing Touch, spellcasting, Spirit Jar, Disrupt Life, and Deathly Teleport metadata."],
    ["vampire-spawn", "Vampire Spawn", "undead", "CR 5 undead predator with Spider Climb, Claw grapple pressure, Bite drain metadata, and Deathless Agility."],
    ["vampire", "Vampire", "undead", "CR 13 legendary undead predator with Grave Strike grapple pressure, Bite drain, Charm, Shape-Shift, and Misty Escape metadata."],
    ["medusa", "Medusa", "monstrosity", "CR 6 monstrosity with Claw, Snake Hair, Poison Ray, and Petrifying Gaze condition metadata."],
    ["hydra", "Hydra", "monstrosity", "Huge CR 8 monstrosity with Multiple Heads, Reactive Heads, Swim speed, and scaling Bite multiattack pressure."],
    ["wyvern", "Wyvern", "dragon", "Large CR 6 flying dragon with Bite and poison Sting pressure."],
    ["blue-dragon-wyrmling", "Blue Dragon Wyrmling", "dragon", "Medium CR 3 burrowing chromatic dragon with Lightning immunity, Rend, and Lightning Breath."],
    ["young-blue-dragon", "Young Blue Dragon", "dragon", "Large CR 9 burrowing chromatic dragon with Rend and Lightning Breath."],
    ["adult-blue-dragon", "Adult Blue Dragon", "dragon", "Huge CR 16 burrowing chromatic dragon with Legendary Resistance, Spellcasting, Lightning Breath, and legendary action metadata."],
    ["ancient-blue-dragon", "Ancient Blue Dragon", "dragon", "Gargantuan CR 23 burrowing chromatic dragon with Legendary Resistance, apex Lightning Breath, Spellcasting, and legendary action metadata."],
    ["green-dragon-wyrmling", "Green Dragon Wyrmling", "dragon", "Medium CR 2 amphibious chromatic dragon with Poison immunity, Rend, and Poison Breath."],
    ["young-green-dragon", "Young Green Dragon", "dragon", "Large CR 8 amphibious chromatic dragon with Deception, swim mobility, Rend, and Poison Breath."],
    ["adult-green-dragon", "Adult Green Dragon", "dragon", "Huge CR 15 amphibious chromatic dragon with Legendary Resistance, Spellcasting, Poison Breath, and legendary action metadata."],
    ["ancient-green-dragon", "Ancient Green Dragon", "dragon", "Gargantuan CR 22 amphibious chromatic dragon with Legendary Resistance, apex Poison Breath, Spellcasting, and legendary action metadata."],
    ["black-dragon-wyrmling", "Black Dragon Wyrmling", "dragon", "Medium CR 2 amphibious chromatic dragon with Acid immunity, Rend, and Acid Breath."],
    ["young-black-dragon", "Young Black Dragon", "dragon", "Large CR 7 amphibious chromatic dragon with swim mobility, Rend, and Acid Breath."],
    ["adult-black-dragon", "Adult Black Dragon", "dragon", "Huge CR 14 amphibious chromatic dragon with Legendary Resistance, Spellcasting, Acid Breath, and legendary action metadata."],
    ["ancient-black-dragon", "Ancient Black Dragon", "dragon", "Gargantuan CR 21 amphibious chromatic dragon with Legendary Resistance, apex Acid Breath, Spellcasting, and legendary action metadata."],
    ["white-dragon-wyrmling", "White Dragon Wyrmling", "dragon", "Medium CR 2 chromatic dragon with Ice Walk, Cold immunity, Rend, and Cold Breath."],
    ["young-white-dragon", "Young White Dragon", "dragon", "Large CR 6 chromatic dragon with Ice Walk, burrow/swim mobility, Rend, and Cold Breath."],
    ["adult-white-dragon", "Adult White Dragon", "dragon", "Huge CR 13 chromatic dragon with Legendary Resistance, Ice Walk, Cold Breath, and legendary action metadata."],
    ["ancient-white-dragon", "Ancient White Dragon", "dragon", "Gargantuan CR 20 chromatic dragon with Legendary Resistance, apex Cold Breath, and legendary action metadata."],
    ["young-red-dragon", "Young Red Dragon", "dragon", "Large CR 10 chromatic dragon with high-XP encounter pressure and Fire Breath."],
    ["adult-red-dragon", "Adult Red Dragon", "dragon", "Huge CR 17 chromatic dragon with Legendary Resistance, Spellcasting, and devastating Fire Breath."],
    ["ancient-red-dragon", "Ancient Red Dragon", "dragon", "Gargantuan CR 24 chromatic dragon with Legendary Resistance, legendary actions, Spellcasting, and apex Fire Breath."],
  ];
}
