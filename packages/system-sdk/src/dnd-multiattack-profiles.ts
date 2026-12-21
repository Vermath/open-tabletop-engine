/**
 * SRD 5.2.1 monster Actions. Each routine is one complete alternative.
 * Entries within it can be spent in any order, one named choice per slot.
 * No actor text, copied summary or request supplies an attack allowance.
 */
export type AttackSlot = readonly string[];
export type AttackRoutine = readonly AttackSlot[];
export interface MultiattackProfile {
  routines: readonly AttackRoutine[];
  /** A named replacement is a declaration only. Adjudicate the spell separately. */
  spell?: string;
}

const profiles = new Map<string, MultiattackProfile>();
function add(ids: string, ...routines: AttackRoutine[]) {
  for (const id of ids.split(" ")) profiles.set(id, { routines });
}
function spell(id: string, name: string, routine: AttackRoutine) {
  profiles.set(id, { spell: name, routines: [routine] });
}
const slots = (count: number, ...names: string[]): AttackRoutine => Array<AttackSlot>(count).fill(names);
const two = (ids: string, ...names: string[]) => add(ids, slots(2, ...names));
const three = (ids: string, ...names: string[]) => add(ids, slots(3, ...names));
const pair = (ids: string, left: string, right: string) => add(ids, [[left], [right]]);
const twiceAnd = (ids: string, repeated: string, ...last: string[]) => add(ids, [[repeated], [repeated], last]);

// Repeats and attacks that explicitly permit a mix.
two("animated-armor flesh-golem water-elemental", "Slam");
two("ankylosaurus", "Tail");
two("ape shield-guardian giant-ape", "Fist");
two("archelon bulette death-dog giant-shark hell-hound hippopotamus phase-spider pseudodragon ghoul", "Bite");
two("violet-fungus", "Rotting Touch");
two("gargoyle green-hag half-dragon night-hag sahuagin-warrior", "Claw");
two("elephant triceratops mammoth", "Gore");
two("griffon hippogriff saber-toothed-tiger black-bear polar-bear owlbear giant-eagle", "Rend");
two("gold-dragon-wyrmling bronze-dragon-wyrmling silver-dragon-wyrmling red-dragon-wyrmling blue-dragon-wyrmling green-dragon-wyrmling white-dragon-wyrmling black-dragon-wyrmling", "Rend");
two("ghost", "Withering Touch");
two("air-elemental", "Thunderous Slam");
two("fire-elemental", "Burn");
two("vrock", "Shred");
two("incubus", "Restless Touch");
two("deva", "Holy Mace");
three("sphinx-of-lore", "Claw");
three("hezrou nalfeshnee troll young-red-dragon young-blue-dragon young-green-dragon young-white-dragon adult-white-dragon ancient-white-dragon young-black-dragon", "Rend");
three("mage", "Arcane Burst");
three("assassin", "Shortsword", "Light Crossbow");
two("bugbear-stalker", "Javelin", "Morningstar");
two("centaur-trooper", "Pike", "Longbow");
three("drider", "Foreleg", "Poison Burst");
two("druid", "Vine Staff", "Verdant Wisp");
three("efreeti", "Heated Blade", "Hurl Flame");
two("frost-giant", "Frost Axe", "Great Bow");
two("fire-giant", "Flame Sword", "Hammer Throw");
two("guardian-naga", "Bite", "Poisonous Spittle");
two("hill-giant", "Tree Club", "Trash Lob");
two("merrow", "Bite", "Claw", "Harpoon");
three("pirate-captain", "Rapier", "Pistol");
two("priest", "Mace", "Radiant Flame");
two("scout", "Shortsword", "Longbow");
two("bandit-captain", "Scimitar", "Pistol");
two("goblin-boss", "Scimitar", "Shortbow");
two("earth-elemental", "Slam", "Rock Launch");
three("manticore", "Rend", "Tail Spike");
two("stone-giant", "Stone Club", "Boulder");
two("stone-golem", "Slam", "Force Bolt");
two("storm-giant", "Storm Sword", "Thunderbolt");
two("iron-golem", "Bladed Arm", "Fiery Bolt");
two("guard-captain", "Javelin", "Longsword");
two("hobgoblin-captain", "Greatsword", "Longbow");
two("knight warrior-veteran", "Greatsword", "Heavy Crossbow");
three("lich", "Eldritch Burst", "Paralyzing Touch");
three("djinni", "Storm Blade", "Storm Bolt");
two("tough-boss", "Warhammer", "Heavy Crossbow");

// Named attacks, additional uses and mutually exclusive routines.
twiceAnd("aboleth", "Tentacle", "Consume Memories", "Dominate Mind");
pair("behir giant-constrictor-snake", "Bite", "Constrict");
twiceAnd("chuul", "Pincer", "Paralyzing Tentacles");
twiceAnd("cloaker", "Tail", "Attach");
twiceAnd("doppelganger", "Slam", "Unsettling Visage");
pair("ettercap brown-bear", "Bite", "Claw");
pair("ettin", "Battleaxe", "Morningstar");
pair("giant-crocodile tyrannosaurus-rex", "Bite", "Tail");
twiceAnd("giant-scorpion", "Claw", "Sting");
twiceAnd("gibbering-mouther", "Bite", "Blinding Spittle");
twiceAnd("glabrezu", "Pincer", "Pummel", "Spellcasting");
pair("grick", "Beak", "Tentacles");
twiceAnd("otyugh", "Tentacle", "Bite");
add("planetar", slots(3, "Radiant Sword"), slots(2, "Holy Burst"));
add("roper", [["Tentacle"], ["Tentacle"], ["Reel"], ["Bite"], ["Bite"]]);
twiceAnd("sphinx-of-valor", "Claw", "Roar");
twiceAnd("rust-monster", "Antennae", "Bite");
add("succubus", [["Fiendish Touch"], ["Charm", "Draining Kiss"]]);
pair("balor", "Flame Whip", "Lightning Blade");
pair("bearded-devil", "Beard", "Infernal Glaive");
add("barbed-devil", [["Claws"], ["Tail"]], slots(2, "Hurl Flame"));
twiceAnd("bone-devil", "Claw", "Infernal Sting");
twiceAnd("chain-devil", "Chain", "Conjure Infernal Chain");
add("erinyes", [...slots(3, "Withering Sword"), ["Entangling Rope"]]);
add("xorn", [["Bite"], ...slots(3, "Claw")]);
twiceAnd("kraken", "Tentacle", "Fling", "Lightning Strike", "Swallow");
twiceAnd("mummy", "Rotting Fist", "Dreadful Glare");
pair("purple-worm", "Bite", "Tail Stinger");
add("mummy-lord", [["Rotting Fist", "Channel Negative Energy"], ["Dreadful Glare"]]);
twiceAnd("vampire-spawn", "Claw", "Bite");
twiceAnd("vampire", "Grave Strike", "Bite");
add("medusa", [["Claw"], ["Claw"], ["Snake Hair"]], slots(3, "Poison Ray"));
pair("wyvern", "Bite", "Sting");

// Replacements spend the specified attack, including when chosen first.
add("chimera", [["Ram"], ["Bite"], ["Claw", "Fire Breath"]]);
spell("cloud-giant", "Fog Cloud", [["Thunderous Mace", "Thundercloud"], ["Thunderous Mace", "Thundercloud", "Spellcasting"]]);
twiceAnd("dragon-turtle", "Bite", "Bite", "Tail");
spell("dryad", "Charm Monster", [["Vine Lash", "Thorn Burst"], ["Spellcasting"]]);
twiceAnd("gladiator", "Spear", "Spear", "Shield Bash");
add("lion", [["Rend"], ["Rend", "Roar"]]);
add("oni", [["Claw", "Nightmare Ray"], ["Claw", "Nightmare Ray", "Spellcasting"]]);
add("pirate", [["Dagger"], ["Dagger", "Enthralling Panache"]]);
add("roc", [["Beak"], ["Beak", "Talons"]]);
add("wight", [["Necrotic Sword", "Necrotic Bow"], ["Necrotic Sword", "Necrotic Bow", "Life Drain"]]);
add("salamander", [["Flame Spear"], ["Flame Spear", "Constrict"]]);
twiceAnd("shambling-mound", "Charged Tendril", "Charged Tendril", "Engulf");
add("solar", [["Flying Sword"], ["Flying Sword", "Slaying Bow"]]);
twiceAnd("invisible-stalker", "Wind Swipe", "Wind Swipe", "Vortex");
add("horned-devil", [...slots(2, "Searing Fork", "Hurl Flame"), ["Searing Fork", "Hurl Flame", "Infernal Tail"]]);
twiceAnd("ice-devil", "Ice Spear", "Ice Spear", "Tail");
add("werebear", [["Handaxe", "Rend"], ["Handaxe", "Rend", "Bite"]]);
add("wereboar", [["Javelin", "Tusk"], ["Javelin", "Tusk", "Gore"]]);
add("wererat", [["Scratch", "Hand Crossbow"], ["Scratch", "Hand Crossbow", "Bite"]]);
add("weretiger werewolf", [["Scratch", "Longbow"], ["Scratch", "Longbow", "Bite"]]);
add("lamia", [["Claw"], ["Claw", "Corrupting Touch"]]);

// A young brass dragon trades *two* Rends for Sleep Breath.
add("young-brass-dragon", slots(3, "Rend"), [["Rend"], ["Sleep Breath"]]);
function dragon(color: string, adult: string, ancient: string, breath?: string) {
  if (breath && color !== "brass") twiceAnd("young-" + color + "-dragon", "Rend", "Rend", breath);
  const replacement = ["Rend", "Spellcasting", ...(breath ? [breath] : [])];
  const routine = [["Rend"], ["Rend"], replacement];
  spell("adult-" + color + "-dragon", adult, routine);
  spell("ancient-" + color + "-dragon", ancient, routine);
}
dragon("gold", "Guiding Bolt (level 2)", "Guiding Bolt (level 4)", "Weakening Breath");
dragon("brass", "Scorching Ray", "Scorching Ray (level 3)", "Sleep Breath");
dragon("bronze", "Guiding Bolt (level 2)", "Guiding Bolt (level 2)", "Repulsion Breath");
dragon("copper", "Mind Spike (level 4)", "Mind Spike (level 5)", "Slowing Breath");
dragon("silver", "Ice Knife", "Ice Knife (level 2)", "Paralyzing Breath");
dragon("red", "Scorching Ray", "Scorching Ray (level 3)");
dragon("blue", "Shatter", "Shatter (level 3)");
dragon("green", "Mind Spike (level 3)", "Mind Spike (level 5)");
dragon("black", "Acid Arrow (level 3)", "Acid Arrow (level 4)");

export function monsterRoutine(id: string, hastened = false): MultiattackProfile | undefined {
  if (id === "clay-golem") return { routines: [slots(hastened ? 3 : 2, "Slam")] };
  return profiles.get(id);
}

export function draconicSpiritRoutine(level: number): MultiattackProfile {
  return { routines: [[...slots(Math.floor(level / 2), "Rend"), ["Breath Weapon"]]] };
}
