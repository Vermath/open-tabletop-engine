import type { RollableTableInput } from "@open-tabletop/core";

function starter(name: string, category: RollableTableInput["category"], results: [string, string, string, string, string, string]) {
  // Each story uses the same d20 curve. The last line is a one-face twist.
  const weights = [6, 4, 4, 3, 2, 1];
  return { name, category, entries: results.map((text, index) => ({ text, weight: weights[index]! })) };
}

export const tableStarters = [
  {
    setting: "Fogbound harbor",
    tables: [
      starter("Low tide finds", "loot", [
        "A pocket full of red bridge tokens, still warm.",
        "A spool of fishing line that knots itself near a lie.",
        "A jar of pickled lightning. One flash remains.",
        "Three brass scales stamped with the harbor seal.",
        "A pearl with a tiny ship circling inside.",
        "The key to a cellar that only exists at low tide.",
      ]),
      starter("On the night watch", "encounter", [
        "A porter needs a hand carrying a crate that keeps sneezing.",
        "Two customs officers are checking everyone’s shadows.",
        "A drifting skiff trails a string of lit paper lanterns.",
        "A boy in an admiral’s coat mistakes you for his crew.",
        "The ferry arrives full of passengers fast asleep.",
        "Every ship sounds its horn as a tower rises from the bay.",
      ]),
      starter("Whispers on the quay", "rumor", [
        "The lamp keeper pays double for blue glass this week.",
        "The ferry guild is looking for someone who can read knots.",
        "At midnight, the auctioneer sells one hour of perfect fog.",
        "The gulls have started bringing back wedding rings.",
        "There’s a dry staircase under the old diving bell.",
        "One of the harbor islands has been slowly sailing away.",
      ]),
    ],
  },
  {
    setting: "Moonlit orchard",
    tables: [
      starter("Under the roots", "loot", [
        "A handful of seeds that sprout silver leaves by sunrise.",
        "A linen map embroidered with last winter’s footprints.",
        "A spoon carved from wood that never quite stops growing.",
        "A stoppered vial marked ‘An excellent afternoon.’",
        "A mirror that shows the nearest unlocked gate.",
        "A moonstone plum with a sleeping knight inside the pit.",
      ]),
      starter("Along the cider trail", "encounter", [
        "A beekeeper offers honey in exchange for a good story.",
        "A fox in a waistcoat is selling tickets to a trial.",
        "A runaway cider cart is gathering speed uphill.",
        "A dozen scarecrows lean in to hear what you say next.",
        "A stag shakes a shower of keys from its antlers.",
        "The entire path folds into an envelope addressed to you.",
      ]),
      starter("Harvest gossip", "rumor", [
        "Three trees on the western slope fruit all winter.",
        "A new song makes the cider press work without a miller.",
        "The prize pie was stolen through a locked window.",
        "The mayor grows a different name under each apple tree.",
        "The old wishing well has started asking for refunds.",
        "Someone has planted a second moon.",
      ]),
    ],
  },
  {
    setting: "Last skyrail",
    tables: [
      starter("Left luggage", "loot", [
        "A ticket punched for yesterday’s last train.",
        "A pocket barometer with a setting for laughter.",
        "A bundle of silk parachutes sized for mice.",
        "A silver whistle that calls a gust of tailwind.",
        "A glass compass pointing straight up.",
        "A tiny suitcase containing a full-sized hotel room.",
      ]),
      starter("Between stations", "encounter", [
        "An exhausted conductor asks you to count the carriages.",
        "A courier’s parcel has slipped through a gap in the clouds.",
        "A band of musicians plays the same four notes at every bend.",
        "Two rival spies have tickets for the same seat.",
        "A cloud whale swims alongside the dining car.",
        "Your train passes itself coming the other way.",
      ]),
      starter("Platform talk", "rumor", [
        "The buffet accepts foreign coins and sincere apologies.",
        "The rail workers are hiding a nest of tiny storms.",
        "The station clock has been losing a day each week.",
        "The real passengers board through the windows after dark.",
        "There’s a carriage for people who missed their stop years ago.",
        "On its final run the train will carry the entire station.",
      ]),
    ],
  },
];
