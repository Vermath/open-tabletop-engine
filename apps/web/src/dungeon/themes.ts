export const themes = {
  cistern: { title: "Sunken Archive", motif: "Moss, bronze and deep water", light: "#ffa957", magic: "#59ecda" },
  foundry: { title: "Ashen Foundry", motif: "Basalt, iron and molten gold", light: "#ff9338", magic: "#ff562a" },
  cloister: { title: "Moonlit Cloister", motif: "Marble, indigo and starlight", light: "#91d6ff", magic: "#cb91fa" },
};
export type Theme = keyof typeof themes;

export const roomRoles = ["entry", "hall", "pool", "study", "stores", "chapel", "tombs", "garden", "vault"] as const;
export type Role = typeof roomRoles[number];
type RoomStory = readonly [name: string, note: string];
type Adventure = { title: string; hook: string } & Record<Role, RoomStory>;

export const stories: Record<Theme, Adventure> = {
  cistern: {
    title: "The Archive of ",
    hook: "The flood stole every written name in the valley. Bring back the pearl at the heart of the archive. Each forced door raises the water one step on the entrance stair.",
    entry: ["Tide stair", "A dry line on the fifth step marks the last flood. A breath held underwater lets you hear a voice listing the missing names."],
    hall: ["The bronze chart", "The compass turns toward whoever last spoke. Say a forgotten name to hear the vault bell answer. Three careless shouts wake the eels."],
    pool: ["Ink reservoir", "A pearl diver is tangled in the reeds. Free her and she teaches you to breathe the ink. Take her silver blade and the pool runs black."],
    study: ["Drying room", "Only the underside of the chart is legible. It shows a pearl cradled in wet cloth, with the warning ‘Never let it see the sun.’"],
    stores: ["Salvager’s cache", "Three waxed satchels, a coil of line and a letter offering gold for the pearl. The seal matches the crest on the party’s invitation."],
    chapel: ["Shrine of echoes", "Whisper one true memory. A bronze mask repeats it in the voice of a drowned relative and reveals the safest way back."],
    tombs: ["Blank memorials", "Every plaque is empty except one that bears a party member’s name. Rub it with charcoal to return a stolen memory."],
    garden: ["The drowned orchard", "A pale fruit grows on a root in the stone. It grants one hour of underwater sight and a longing to stay below."],
    vault: ["Heart of the tide", "The pearl is a nest of names guarded by a blind archivist. Return a lost name willingly or wrap the pearl in wet cloth before she sounds the flood bell."],
  },
  foundry: {
    title: "The Forge of ",
    hook: "An abandoned forge has begun striking a war rhythm. Stop the heart hammer before the army below wakes. Each loud clash brings another iron sentry to the nearest door.",
    entry: ["Coal steps", "Fresh boot prints lead inward. A discarded leather apron holds a slate tally with one mark missing from a set of eight."],
    hall: ["Strike wheel", "The wheel marks every hammer blow. Wedge a spike under the brass pointer to buy a few quiet minutes. The next strike shatters it."],
    pool: ["Quenching pit", "Blue salt crusts the iron rim. A fistful cools red-hot metal instantly. Disturbing the surface draws a curious cinder spirit."],
    study: ["Mould library", "A cracked tablet diagrams the hammer’s release. Pull the gold handle on the silent eighth beat. Pulling early trips the warning gong."],
    stores: ["Chain store", "A rattling crate holds a defecting iron scout. Wind its spring and it can draw guards away once before the spring breaks."],
    chapel: ["The first anvil", "Offer a weapon to the anvil. It returns perfectly balanced but rings like a bell whenever someone nearby tells a lie."],
    tombs: ["Smiths at rest", "Stone figures grip cold chisels. The smallest holds a copper key and asks for the name of a craft worth saving."],
    garden: ["Cinder beds", "Heat-loving mushrooms glow when footsteps approach. A handful makes a silent signal for anyone watching the door."],
    vault: ["Heart hammer", "An ironwright is chained to the hammer. Free her with the eighth-beat release or cool the main spring with salt. Breaking the anvil stops the machine and wakes its last guard."],
  },
  cloister: {
    title: "The Cloister of ",
    hook: "The moon has been missing for three nights. A silver mirror holds it captive. Each lie spoken here creates a silent reflection that follows the speaker.",
    entry: ["Pilgrim stair", "Silver dust coats the steps. One set of footprints walks both ways at once. Follow the cooler trail to avoid disturbing the sleeping monks."],
    hall: ["Star dial", "The dial casts two shadows. Align them with a lantern and the face reveals the word ‘Dawn’ in the language of whoever is looking."],
    pool: ["Still water", "The water shows tomorrow’s sky. A reflection offers an honest answer in exchange for the memory of someone’s face."],
    study: ["Book of eclipses", "A margin sketch shows a mirror face-down in a pool. A pencilled warning reads ‘Name the dawn before turning the glass.’"],
    stores: ["Veil room", "A box holds gauze masks. A worn mask hides its wearer from reflections but makes them invisible to friends in dim light."],
    chapel: ["The glass choir", "Six glass bells hang in silence. Ring the lowest note to draw the reflections here for one minute. The highest wakes their master."],
    tombs: ["Sleepless twins", "Neither effigy casts a shadow. A pilgrim hiding behind them saw the abbot carry a bright mirror into the last chamber."],
    garden: ["Night orchard", "White blooms open only in darkness. A single petal held under the tongue makes the next spoken promise binding until sunrise."],
    vault: ["Mirror of dusk", "The abbot guards the moon to keep a sick child from aging. Name the dawn and turn the mirror face-down to free it, or persuade him to let the night end."],
  },
};
