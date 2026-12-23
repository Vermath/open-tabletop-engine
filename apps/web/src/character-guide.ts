/** Plain-language help for the level-one choices. Short summaries in our own words of
 * what each SRD 5.2.1 rule does. The rules engine, not this text, decides the sheet. */

const spellcasting = (ability: string, how: string) => `Cast spells with ${ability}. ${how}`;

interface ClassGuide {
  role: string;
  wears: string;
  features: Record<string, string>;
}

export const classGuides: Readonly<Record<string, ClassGuide>> = {
  fighter: {
    role: "Tough weapon expert", wears: "All armor and shields",
    features: {
      "Fighting Style": "A combat specialty you choose below.",
      "Second Wind": "Bonus Action: regain 1d10 + your Fighter level in Hit Points. Two uses.",
      "Weapon Mastery": "Your chosen weapons gain a special effect, such as knocking a target down."
    }
  },
  barbarian: {
    role: "Fearless bruiser", wears: "Light and medium armor, shields",
    features: {
      Rage: "Bonus Action: hit harder and halve most weapon damage you take. Two uses.",
      "Unarmored Defense": "Without armor, your AC is 10 + Dexterity + Constitution.",
      "Weapon Mastery": "Your chosen weapons gain a special effect, such as knocking a target down."
    }
  },
  bard: {
    role: "Versatile support caster", wears: "Light armor",
    features: {
      "Bardic Inspiration": "Bonus Action: give an ally a d6 to add to a roll that failed.",
      Spellcasting: spellcasting("Charisma", "You heal, charm and hinder.")
    }
  },
  cleric: {
    role: "Healer and protector", wears: "Light and medium armor, shields",
    features: {
      Spellcasting: spellcasting("Wisdom", "Change your prepared spells after a Long Rest."),
      "Divine Order": "Lean toward the battlefield or toward magic. Choose below."
    }
  },
  druid: {
    role: "Nature caster", wears: "Light armor and shields",
    features: {
      Spellcasting: spellcasting("Wisdom", "Change your prepared spells after a Long Rest."),
      Druidic: "You know the Druids’ secret language and can always speak with animals.",
      "Primal Order": "Lean toward magic or toward the front line. Choose below."
    }
  },
  paladin: {
    role: "Armored holy warrior", wears: "All armor and shields",
    features: {
      "Lay On Hands": "Bonus Action: heal by touch from a pool of 5 Hit Points per level.",
      Spellcasting: spellcasting("Charisma", "You get a few spells to support your sword arm."),
      "Weapon Mastery": "Your chosen weapons gain a special effect, such as knocking a target down."
    }
  },
  ranger: {
    role: "Hunter and scout", wears: "Light and medium armor, shields",
    features: {
      Spellcasting: spellcasting("Wisdom", "You get a few spells for tracking and survival."),
      "Favored Enemy": "Hunter’s Mark is always ready. Cast it twice per Long Rest for free.",
      "Weapon Mastery": "Your chosen weapons gain a special effect, such as knocking a target down."
    }
  },
  monk: {
    role: "Fast martial artist", wears: "No armor",
    features: {
      "Martial Arts": "Fight with Dexterity, and punch or kick again as a Bonus Action.",
      "Unarmored Defense": "Without armor or a shield, your AC is 10 + Dexterity + Wisdom."
    }
  },
  sorcerer: {
    role: "Born with raw magic", wears: "No armor",
    features: {
      Spellcasting: spellcasting("Charisma", "You know few spells but cast them well."),
      "Innate Sorcery": "Bonus Action: for a minute your spells hit more often and are harder to resist. Two uses."
    }
  },
  warlock: {
    role: "Caster with a patron", wears: "Light armor",
    features: {
      "Eldritch Invocations": "A lasting magical gift you choose below.",
      "Pact Magic": "Your spell slot comes back after a Short Rest. You cast with Charisma."
    }
  },
  wizard: {
    role: "Widest choice of spells", wears: "No armor",
    features: {
      Spellcasting: spellcasting("Intelligence", "Prepare from your spellbook after each Long Rest."),
      "Ritual Adept": "Cast rituals from your spellbook without preparing them.",
      "Arcane Recovery": "Once per Long Rest, get spell slots back on a Short Rest."
    }
  },
  rogue: {
    role: "Sneaky skill expert", wears: "Light armor",
    features: {
      Expertise: "Double your Proficiency Bonus in two skills.",
      "Sneak Attack": "Once per turn, deal 1d6 more when you have Advantage or an ally is beside the target.",
      "Thieves' Cant": "You know the thieves’ secret language and one more.",
      "Weapon Mastery": "Your chosen weapons gain a special effect, such as slipping in a second strike."
    }
  }
};

export const speciesGuides: Readonly<Record<string, string>> = {
  dragonborn: "Proud descendants of dragons who breathe fire, frost or worse.",
  dwarf: "Sturdy folk of stone and forge, hard to poison and harder to kill.",
  elf: "Graceful and long-lived, with magic in the blood.",
  gnome: "Small, clever tinkerers who shrug off mental magic.",
  goliath: "Towering kin of giants with a giant’s gift.",
  halfling: "Small, brave and remarkably lucky.",
  human: "Adaptable people with an extra skill and an extra feat.",
  orc: "Relentless and quick to close in, even at death’s door.",
  tiefling: "Touched by the lower planes, with innate magic to match."
};

export const traitGuides: Readonly<Record<string, string>> = {
  "Draconic Ancestry": "Your dragon ancestor sets the damage your breath deals.",
  "Breath Weapon": "Swap an attack for a cone or line of 1d10 damage.",
  "Damage Resistance": "Take half damage of your ancestor’s type.",
  Darkvision: "See in the dark as if it were dim light.",
  "Draconic Flight": "From level 5, grow wings and fly for 10 minutes.",
  "Dwarven Resilience": "Resist Poison damage and shake off being Poisoned.",
  "Dwarven Toughness": "One more Hit Point at every level.",
  Stonecunning: "Bonus Action: feel movement through stone within 60 feet.",
  "Elven Lineage": "A cantrip now, more spells at levels 3 and 5.",
  "Fey Ancestry": "Advantage on saves against being Charmed.",
  "Keen Senses": "Proficiency in Insight, Perception or Survival. Add it on the finished sheet.",
  Trance: "Rest in 4 hours, fully aware.",
  "Gnomish Cunning": "Advantage on Intelligence, Wisdom and Charisma saves.",
  "Gnomish Lineage": "Small magical tricks from the forest or the workshop.",
  "Giant Ancestry": "One giant’s gift, usable twice per Long Rest.",
  "Large Form": "From level 5, grow Large for 10 minutes.",
  "Powerful Build": "Carry more and break free of grapples.",
  Brave: "Advantage on saves against being Frightened.",
  "Halfling Nimbleness": "Move through bigger creatures’ spaces.",
  Luck: "Reroll a 1 on a d20 test.",
  "Naturally Stealthy": "Hide behind any creature bigger than you.",
  Resourceful: "Gain Heroic Inspiration after every Long Rest.",
  Skillful: "Proficiency in one skill of your choice.",
  Versatile: "One extra origin feat.",
  "Adrenaline Rush": "Bonus Action: Dash and gain a few Temporary Hit Points.",
  "Relentless Endurance": "Once per Long Rest, drop to 1 Hit Point instead of 0.",
  "Fiendish Legacy": "A resistance and a cantrip now, more spells at levels 3 and 5.",
  "Otherworldly Presence": "You know the Thaumaturgy cantrip."
};

export const gnomeLineageGuides: Readonly<Record<string, string>> = {
  "forest-gnome": "Cast Minor Illusion and speak with small animals.",
  "rock-gnome": "Cast Mending and Prestidigitation, and build tiny clockwork toys."
};

export const backgroundGuides: Readonly<Record<string, string>> = {
  acolyte: "You served in a temple and learned its rites.",
  criminal: "You lived by quick hands and quicker exits.",
  sage: "You spent years among books and scholars.",
  soldier: "You trained for war and learned to hold a line."
};

export const featGuides: Readonly<Record<string, string>> = {
  Alert: "Add your Proficiency Bonus to Initiative, and swap places in the order with an ally.",
  "Magic Initiate (Cleric)": "Two Cleric cantrips and a level 1 spell, free once per Long Rest.",
  "Magic Initiate (Druid)": "Two Druid cantrips and a level 1 spell, free once per Long Rest.",
  "Magic Initiate (Wizard)": "Two Wizard cantrips and a level 1 spell, free once per Long Rest.",
  "Savage Attacker": "Once per turn, roll weapon damage twice and keep the better roll.",
  Skilled: "Proficiency in any three skills or tools."
};

export const masteryGuides: Readonly<Record<string, string>> = {
  cleave: "Hit a second creature beside the first.",
  graze: "Deal a little damage even on a miss.",
  nick: "Make your off-hand attack without a Bonus Action.",
  push: "Push the target 10 feet.",
  sap: "The target’s next attack has Disadvantage.",
  slow: "Cut the target’s Speed by 10 feet.",
  topple: "The target may fall Prone.",
  vex: "Your next attack on the target has Advantage."
};

export const skillGuides: Readonly<Record<string, string>> = {
  acrobatics: "Keep your balance and tumble",
  "animal-handling": "Calm and direct animals",
  arcana: "Know about magic",
  athletics: "Climb, jump, swim and grapple",
  deception: "Lie convincingly",
  history: "Recall past events",
  insight: "Read people’s intentions",
  intimidation: "Scare people into line",
  investigation: "Find clues and work things out",
  medicine: "Diagnose and stabilize",
  nature: "Know plants, beasts and weather",
  perception: "Notice what others miss",
  performance: "Entertain a crowd",
  persuasion: "Win people over",
  religion: "Know gods and rites",
  "sleight-of-hand": "Pick pockets and palm things",
  stealth: "Move without being noticed",
  survival: "Track, forage and navigate"
};

export const abilityGuides: Readonly<Record<string, string>> = {
  strength: "Melee hits, lifting",
  dexterity: "AC, bows, stealth",
  constitution: "Hit Points",
  intelligence: "Knowledge, Wizard spells",
  wisdom: "Awareness, divine spells",
  charisma: "Persuasion, innate magic"
};
